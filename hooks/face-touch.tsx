import type { ClientModule } from 'claude-code'

// 入力欄のふちの塊を描き、さわられたことを hooks 側へ知らせる。
// 浮かせた部品の「何も描いていない部分」はカーソルを下へ素通しするので、
// 塊そのものをここで描く（描いた部分だけがクリックを受け取る）。
// 領域は塊と同じ大きさだけなので、会話の文字の選択やリンクのクリックは邪魔しない。

// 帯 1 本：[left, top, width, height, color]
type Strip = [number, number, number, number, string]
type Props = {
  w: number
  h: number
  strips: Strip[]
  // 目と口：[left, top, 文字]
  texts: [number, number, string][]
  ink: string
  // この塊が描かれている位置（歩く位置：right, bottom）。ドラッグの行き先をここから決める
  at: [number, number]
}
type State = { ready: true }

// いちばん新しく描いたときの props。カーソルの座標はこの描画を基準にしている
let drawn: Props | undefined

const FaceTouch: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  drawn = props

  if (surface.state === undefined) {
    let down: { x: number; y: number } | undefined
    let dragging = false
    let lastLook = -1

    surface.onPointer(e => {
      const x = e.fine?.x ?? e.x + 0.5
      const y = e.fine?.y ?? e.y + 0.5
      const w = surface.columns || 1
      const h = surface.rows || 1
      switch (e.type) {
        case 'enter':
          lastLook = -1
          surface.post({ t: 'enter', x: x / w })
          break
        case 'leave':
          // ドラッグ中は領域の外の動きも届くので、離れたとはみなさない
          if (down === undefined) surface.post({ t: 'leave', x: x / w, y: y / h })
          break
        case 'down':
          down = { x, y }
          dragging = false
          break
        case 'move':
          if (down !== undefined) {
            const dx = x - down.x
            const dy = y - down.y
            if (dragging || Math.hypot(dx, dy * 2) > 0.8) {
              dragging = true
              // 押した点がカーソルの下に来るように、描かれている位置からの行き先を送る
              const at = drawn?.at ?? [0, 0]
              surface.post({ t: 'drag', right: at[0] - dx, bottom: at[1] - dy })
            }
          } else {
            // 視線を 4 段階で送る。段が変わったときだけ知らせる
            const look = Math.round((x / w) * 3)
            if (look !== lastLook) {
              lastLook = look
              surface.post({ t: 'look', x: x / w })
            }
          }
          break
        case 'up':
          if (down !== undefined) surface.post({ t: dragging ? 'drop' : 'click' })
          down = undefined
          dragging = false
          break
      }
    })
    surface.setState({ ready: true })
  }

  return Box({
    width: props.w,
    height: props.h,
    children: [
      ...props.strips.map(([left, top, width, height, color]) =>
        Box({ position: 'absolute', left, top, width, height, backgroundColor: color }),
      ),
      ...props.texts.map(([left, top, text]) =>
        Box({ position: 'absolute', left, top, children: Text({ color: props.ink, children: text }) }),
      ),
    ],
  })
}

export default FaceTouch

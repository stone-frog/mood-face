import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mood } from '../types'

const IDLE_MS = 5 * 60 * 1000
const TYPING_REST_MS = 2500
const GAZE_STEPS = 6

const mood = atom({ plugin: 'mood-face', key: 'mood' } as const, 'neutral', {
  shape: 'mood-1',
})
// 入力中の視線（0 = 左端 … GAZE_STEPS = 右端）
const gaze = atom({ plugin: 'mood-face', key: 'gaze' } as const, 0, {
  shape: 'gaze-1',
})

// ---------------------------------------------------------------- 表情の判定

type Rule = { mood: Mood; weight: number; pattern: RegExp }

const RULES: Rule[] = [
  {
    mood: 'sorry',
    weight: 3,
    pattern:
      /申し訳|すみません|ごめん|できません|できなかった|失敗しました|うまくいきません|sorry|apolog|unfortunately|i can't|i cannot|unable to/gi,
  },
  {
    mood: 'happy',
    weight: 2,
    // 「〜しました」はただの報告にも付くので入れない（達成を表す言葉だけ）
    pattern:
      /完了|できました|成功|通りました|おめでとう|いいですね|素晴らしい|よかった|うれしい|嬉しい|楽しい|done|success|passed|great|nice|awesome|glad|✅|🎉/gi,
  },
  {
    mood: 'surprised',
    weight: 2,
    pattern: /驚|なんと|意外|びっくり|まさか|実は|！？|!\?|wow|surpris|interesting|unexpected/gi,
  },
  {
    mood: 'curious',
    weight: 1,
    pattern: /[？?]\s*$|でしょうか|ますか[。？?]?\s*$|どちら|どれに|教えてください|which|should i|would you like/gim,
  },
  {
    mood: 'thinking',
    weight: 1,
    pattern: /考え|検討|おそらく|かもしれません|たぶん|うーん|perhaps|maybe|might|probably|i think/gi,
  },
]

export function classify(text: string): Mood {
  const body = text.trim()
  if (body === '') return 'neutral'
  // 末尾の数行ほど「今の気持ち」に近いので重みを足す
  const tail = body.slice(-200)
  let best: Mood = 'neutral'
  let bestScore = 0
  for (const rule of RULES) {
    const hits = (body.match(rule.pattern) ?? []).length
    const tailHits = (tail.match(rule.pattern) ?? []).length
    const score = (hits + tailHits) * rule.weight
    if (score > bestScore) {
      best = rule.mood
      bestScore = score
    }
  }
  return best
}

// ---------------------------------------------------------------- 顔の描画

const BG = '#26252D'
const EYE: Record<Mood, string> = {
  neutral: '#F5C26B',
  happy: '#FFD27A',
  thinking: '#9EC5FF',
  working: '#8FE3C0',
  surprised: '#FFB36B',
  sorry: '#B8B3E6',
  error: '#FF7A7A',
  curious: '#F5C26B',
  sleepy: '#8C8A99',
  typing: '#F5C26B',
}

// ふわふわ浮く速さ（秒）と高さ（px）
const FLOAT: Record<Mood, { dur: number; amp: number }> = {
  neutral: { dur: 3.6, amp: 6 },
  happy: { dur: 2.2, amp: 8 },
  thinking: { dur: 3.0, amp: 5 },
  working: { dur: 1.6, amp: 3 },
  surprised: { dur: 1.4, amp: 7 },
  sorry: { dur: 4.8, amp: 3 },
  error: { dur: 1.0, amp: 2 },
  curious: { dur: 2.8, amp: 6 },
  sleepy: { dur: 6.0, amp: 4 },
  typing: { dur: 3.2, amp: 3 },
}

// ---------------------------------------------------------------- 入力欄のふちの顔

// コマの間隔：歩く・入力中はなめらかに、休んでいるときは控えめに
const TICK_MS = 150
const REST_TICK_MS = 250
// アニメーションの時計（ミリ秒）。見た目が変わったコマだけ書き換える
const tick = atom({ plugin: 'mood-face', key: 'tick' } as const, 0, {
  shape: 'tick-1',
})

// 文字の目。◒ は下を、◓ は上を見ている
const EDGE_EYES: Record<Mood, [string, string]> = {
  neutral: ['●', '●'],
  happy: ['^', '^'],
  thinking: ['◓', '◓'],
  working: ['▬', '▬'],
  surprised: ['◎', '◎'],
  sorry: ['╥', '╥'],
  error: ['×', '×'],
  curious: ['●', '•'],
  sleepy: ['–', '–'],
  typing: ['◒', '◒'],
}

const EDGE_EXTRA: Partial<Record<Mood, string>> = {
  thinking: '…',
  curious: '?',
  sleepy: 'z',
}

// 手描き風（デスクトップ）：小さな点の目と、小さな口
const SKETCH_EYES: Record<Mood, [string, string]> = {
  neutral: ['•', '•'],
  happy: ['•', '•'],
  thinking: ['•', '•'],
  working: ['-', '-'],
  surprised: ['•', '•'],
  sorry: ['•', '•'],
  error: ['×', '×'],
  curious: ['•', '·'],
  sleepy: ['-', '-'],
  typing: ['•', '•'],
}
const MOUTH: Record<Mood, string> = {
  neutral: '·',
  happy: '‿',
  thinking: '·',
  working: '-',
  surprised: 'o',
  sorry: '⌒',
  error: '~',
  curious: '·',
  sleepy: '.',
  typing: '·',
}
// 視線の指定（文字の顔向けの記号）を、手描き風の記号に置きかえる
const SKETCH_GLYPH: Record<string, string> = { '●': '•', '◎': 'o', '◒': '•', '◓': '•' }

const BLINKS: ReadonlySet<Mood> = new Set(['neutral', 'curious', 'typing', 'surprised'])

// 顔の箱の大きさ（セル）
const BOX_W = 10
// 箱の高さ：伸び縮みしても箱の大きさが変わらないように、いちばん伸びたときが入る高さで固定
const BOX_H = 5
// これより下には沈まない：入力欄のふちに隠れないように
const MIN_BOTTOM = 0.15

// 歩く速さ（1 コマで進むセル数）
const SPEED: Record<Mood, number> = {
  neutral: 0.35,
  happy: 0.6,
  thinking: 0.25,
  working: 0.7,
  surprised: 0.9,
  sorry: 0.15,
  error: 0.5,
  curious: 0.45,
  sleepy: 0.12,
  typing: 0.9,
}

export type Walker = {
  // right: チャット欄の右端からのセル数、bottom: 入力欄の上からの行数
  right: number
  bottom: number
  targetRight: number
  targetBottom: number
  restTicks: number
  dir: -1 | 0 | 1
}

export type Room = { cols: number; rows: number }

export function newWalker(): Walker {
  return { right: 3, bottom: 1, targetRight: 3, targetBottom: 1, restTicks: 10, dir: 0 }
}

// 1 コマ進める。random は 0〜1 を返す関数（テストで差し替える）
// 追いかける・ドラッグなど、ふだんの歩き方を上書きするときの行き先と速さ
export type Steer = { targetRight: number; targetBottom: number; speed: number }

// 左側の余裕（セル）。塊は入力欄の横の置き場所から測って置かれ、その置き場所は
// チャット欄の右端より内側にある。その差と、横につぶれたときのふくらみのぶん
const LEFT_MARGIN = 8

export function roomLimits(room: Room): { maxRight: number; maxBottom: number } {
  return {
    maxRight: Math.max(0, room.cols - BOX_W - LEFT_MARGIN),
    maxBottom: Math.max(MIN_BOTTOM, room.rows - BOX_H),
  }
}

export function stepWalker(
  w: Walker,
  room: Room,
  m: Mood,
  g: number,
  random: () => number,
  steer?: Steer,
): Walker {
  const { maxRight, maxBottom } = roomLimits(room)
  let { targetRight, targetBottom, restTicks } = w

  if (steer !== undefined) {
    targetRight = steer.targetRight
    targetBottom = steer.targetBottom
  } else if (m === 'typing') {
    // 入力欄のすぐ上に降りてきて、打つ文字に合わせて左から右へ
    const k = g / GAZE_STEPS
    targetRight = maxRight * (0.75 - 0.5 * k)
    targetBottom = MIN_BOTTOM + 0.35
    restTicks = 0
  } else if (m === 'sleepy') {
    // 右下の隅で丸くなる
    targetRight = 1
    targetBottom = MIN_BOTTOM
  } else {
    const arrived = Math.abs(targetRight - w.right) < 0.05 && Math.abs(targetBottom - w.bottom) < 0.05
    if (arrived) {
      if (restTicks > 0) {
        restTicks -= 1
      } else {
        // 描ける範囲いっぱいを歩く
        targetRight = random() * maxRight
        targetBottom = MIN_BOTTOM + random() * (maxBottom - MIN_BOTTOM)
        restTicks = Math.round((1.5 + random() * 4) * (1000 / REST_TICK_MS))
      }
    }
  }

  targetRight = Math.min(Math.max(targetRight, 0), maxRight)
  targetBottom = Math.min(Math.max(targetBottom, MIN_BOTTOM), maxBottom)

  const dx = targetRight - w.right
  const dy = targetBottom - w.bottom
  const dist = Math.hypot(dx, dy * 2)
  const speed = steer?.speed ?? SPEED[m]
  const f = dist <= speed ? 1 : speed / dist
  const right = w.right + dx * f
  const bottom = w.bottom + dy * f
  // right が減る = 右へ動く
  const moved = right - w.right
  const dir: -1 | 0 | 1 = moved < -0.02 ? 1 : moved > 0.02 ? -1 : 0
  return { right, bottom, targetRight, targetBottom, restTicks, dir }
}

// 目の上書き：eyes は目の字、pos は視線（0 = 左 … 1 = 右）、jump は跳ねる高さ
export type Look = { eyes?: [string, string]; pos?: number; jump?: number; dy?: number; squash?: number }

export function edgeFace(
  m: Mood,
  g: number,
  ms: number,
  w: Walker = newWalker(),
  look: Look = {},
  sketch = false,
): { line: string; bottom: number; right: number; wave: number; dy: number; mouth: string; mouthAt: number } {
  const { dur } = FLOAT[m]
  // 伸び縮みの周期（-1..1）。輪郭の変形に使う。うとうと中は止まって眠る（コマ送りも止める）
  const wave = look.squash ?? (m === 'sleepy' ? -1 : Math.sin((ms / (dur * 1000)) * Math.PI * 2))
  // 体ごと上下には動かさない（ふわふわは輪郭の伸び縮みだけで見せる）。クリックで喜んで跳ねるときだけ浮く
  const bottom = Math.max(MIN_BOTTOM, w.bottom + (look.jump ?? 0))

  // まばたき：4.5 秒に 1 回、1 コマだけ
  const blink = BLINKS.has(m) && ms % 4500 >= 4500 - REST_TICK_MS
  let [a, b] = blink && look.eyes === undefined ? ['–', '–'] : (look.eyes ?? (sketch ? SKETCH_EYES[m] : EDGE_EYES[m]))
  if (sketch) {
    a = SKETCH_GLYPH[a] ?? (a === '–' ? '-' : a)
    b = SKETCH_GLYPH[b] ?? (b === '–' ? '-' : b)
  }

  // 視線：入力中は左（入力欄の打ち始め）から右へ、歩くときは進む向き
  const slots = sketch ? 3 : 4
  const pos =
    look.pos !== undefined
      ? Math.min(slots - 1, Math.max(0, Math.round(look.pos * (slots - 1))))
      : m === 'typing'
      ? Math.round((g / GAZE_STEPS) * (slots - 1))
      : w.dir === 1
        ? slots - 1
        : w.dir === -1
          ? 0
          : 1
  const extra = EDGE_EXTRA[m] ?? ' '
  // 手描き風は目を離して描く（顔の幅の 4 割ほど）
  const eyes = sketch ? `${a}  ${b}` : `${a} ${b}`
  const line = ' '.repeat(pos) + eyes + ' '.repeat(slots - 1 - pos) + extra
  // 口は両目のまん中の下。喜んで跳ねているときは笑う
  const mouth = look.jump !== undefined ? '‿' : MOUTH[m]
  return { line, bottom, right: w.right, wave, dy: look.dy ?? 0, mouth, mouthAt: pos + 1.5 }
}

// ---------------------------------------------------------------- 入力欄のふちの塊
// ここ（BesidePrompt）では SVG もぼかしも使えないので、角の丸い半透明の箱を
// 重ねてグラデーションと光沢をまねる。位置と大きさはセル単位（小数可）

export type Layer = {
  left: number
  top: number
  width: number
  height: number
  color: string
}

// 2 色を混ぜる（透明度に頼らず、無地の色で陰影を作るため）
export function mix(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16))
  return (
    '#' +
    pa
      .map((v, i) => Math.round(v + ((pb[i] ?? v) - v) * t))
      .map(v => v.toString(16).padStart(2, '0'))
      .join('')
  )
}

// 明るい塊：表情の色をうすく溶かした色。目は濃い色で描く
const EYE_DARK = '#3A3542'
export function bodyTop(c: string): string {
  return mix(c, '#FFFFFF', 0.62)
}
export function bodyBottom(c: string): string {
  return mix(c, '#FFFFFF', 0.12)
}

// ---- 手描き風の塊
// 白い体を細い線でかこみ、小さな足（と、ときどき手）をつける。
// 線は横帯を「濃い帯 → 一回り小さい白い帯」の順に重ねて作る（ここでは線を引けないため）
const INK = '#2E2B33'
const BODY_W = 8
const BODY_H = 3.5
const FEET = 0.5
const LINE_X = 0.15 // 輪郭の太さ（横、セル）
const FOOT_W = 1.3 // 足の幅（セル）
const ROWS = 30

export type Arms = 'none' | 'out' | 'up'
export type Pose = { boil?: number; step?: number; arms?: Arms }

const ARMS: Partial<Record<Mood, Arms>> = { happy: 'up', surprised: 'out', working: 'out' }
export function armsFor(m: Mood, jumping: boolean): Arms {
  return jumping ? 'up' : (ARMS[m] ?? 'none')
}

// 手で描いた線のゆらぎ：輪郭の幅を少しだけ波打たせる。boil が変わると描き直したように揺れる
function wobble(t: number, seed: number): number {
  return 0.035 * Math.sin(t * 9 + seed * 1.7) + 0.025 * Math.sin(t * 17 + seed * 2.9)
}
// 縦の位置 t（0..1）での、輪郭の半幅（0..1）。少し下がふっくらした丸
function round(t: number, seed: number): number {
  const c = 0.52
  const d = Math.abs((t - c) / (t < c ? c : 1 - c))
  return Math.pow(Math.max(0, 1 - Math.pow(d, 2.4)), 1 / 2.4) * (1 + wobble(t, seed))
}

// 手：輪郭のふくらみとして描く（線を引くのではなく、体の形が横へゆるく張り出す）。
// 縦の位置 t（0..1）での、片側に張り出す量（セル）
export function armBump(t: number, arms: Arms, seed = 0): number {
  if (arms === 'none') return 0
  // 手描きらしく、少しだけ大きさが揺れる
  const a = (arms === 'up' ? 1.05 : 0.95) * (1 + 0.08 * Math.sin(seed * 2.3))
  if (arms === 'out') {
    // 横へ：体の下半分で、まるく張り出す
    const d = (t - 0.68) / 0.06
    return a * Math.exp(-d * d)
  }
  // 上げた手：上へ長く尾を引き、下はすぐ体に戻る（ななめ上へ伸びたように見える）
  const c = 0.58
  const d = (t - c) / (t < c ? 0.17 : 0.035)
  return a * Math.exp(-d * d)
}

export function blobLayers(
  m: Mood,
  wave: number,
  pose: Pose = {},
): { width: number; height: number; layers: Layer[]; eyesTop: number; faceLeft: number } {
  // ぷにっと：下がったとき（wave = 1）に横へつぶれ、上がるときに縦へ伸びる
  const k = Math.min(0.09, FLOAT[m].amp / 70) * wave
  const seed = pose.boil ?? 0
  const width = BOX_W * (1 + k)
  const bw = BODY_W * (1 + k)
  const bh = BODY_H * (1 - k)
  const height = bh + FEET
  const bl = (width - bw) / 2
  const body = mix(EYE[m], '#FFFFFF', 0.86)
  const layers: Layer[] = []
  const rowH = bh / ROWS
  // 少しだけ左右に傾いた中心線（手描きのゆがみ）
  const center = (t: number) => bl + bw / 2 + 0.12 * Math.sin(t * 5 + seed)

  // 線（外側の形をまるごと濃い色で）。手のぶんだけ両側へ張り出す
  const arms = pose.arms ?? 'none'
  const outer: number[] = []
  for (let i = 0; i < ROWS; i++) {
    const t = (i + 0.5) / ROWS
    const w = Math.max(0.3, bw * round(t, seed) + 2 * armBump(t, arms, seed))
    outer.push(w)
    layers.push({ left: center(t) - w / 2, top: i * rowH, width: w, height: rowH + 0.03, color: INK })
  }
  // 足：体の下のふちが 2 か所、下へまるくふくらむ（線で描かず、輪郭の形で見せる）。
  // 歩くときは交互に短くなる
  const feet = [0.33, 0.67].map((x, j) => ({
    cx: center(1) + (x - 0.5) * bw,
    depth: FEET * (pose.step !== undefined && (pose.step + j) % 2 === 0 ? 0.55 : 1),
  }))
  const footRows = 4
  // 足の行 r（0..footRows-1）での半幅。上は広く、下へいくほど丸くすぼまる
  const footHalf = (r: number) => (FOOT_W / 2) * Math.sqrt(Math.max(0, 1 - Math.pow((r + 0.5) / footRows, 2)))
  for (const ft of feet) {
    const fh = ft.depth / footRows
    for (let r = 0; r < footRows; r++) {
      const h = footHalf(r)
      layers.push({ left: ft.cx - h, top: bh - 0.02 + r * fh, width: 2 * h, height: fh + 0.03, color: INK })
    }
  }
  // 白い体：上下となりの行のうち狭いほうから、線の太さを引いた幅で塗る。
  // いちばん上と下の行は塗らないので、そこが上下の線になる
  for (let i = 1; i < ROWS - 1; i++) {
    const w = Math.min(outer[i - 1] ?? 0, outer[i] ?? 0, outer[i + 1] ?? 0) - 2 * LINE_X
    if (w <= 0) continue
    const t = (i + 0.5) / ROWS
    layers.push({ left: center(t) - w / 2, top: i * rowH, width: w, height: rowH + 0.03, color: body })
  }
  for (const ft of feet) {
    const fh = ft.depth / footRows
    // 体の下の線をまたいで塗り、足と体をひとつながりにする
    const top = FOOT_W / 2 - LINE_X
    layers.push({ left: ft.cx - top, top: bh - rowH * 2.2, width: 2 * top, height: rowH * 2.3, color: body })
    for (let r = 0; r < footRows - 1; r++) {
      const h = Math.min(footHalf(r), footHalf(r + 1)) - LINE_X
      if (h <= 0) continue
      layers.push({ left: ft.cx - h, top: bh - 0.02 + r * fh, width: 2 * h, height: fh + 0.03, color: body })
    }
  }
  return { width, height, layers, eyesTop: bh * 0.4, faceLeft: bl }
}

// 入力欄のふちの塊を 1 コマぶん組み立てる（描画と README のデモ画像の両方で使う）。
// 箱の大きさは固定。塊は箱の下端（足もと）と左右のまん中にそろえる。
// 伸び縮みで箱の大きさが変わると、中身が 1 行ぶん跳んで見えるため
export function edgeDrawing(
  m: Mood,
  g: number,
  ms: number,
  w: Walker,
  look: Look,
): { tw: number; th: number; layers: Layer[]; texts: [number, number, string][]; bottom: number; right: number } {
  const face = edgeFace(m, g, ms, w, look, true)
  const blob = blobLayers(m, face.wave, {
    boil: Math.floor(ms / 600),
    step: w.dir !== 0 ? Math.floor(ms / 200) % 2 : undefined,
    arms: armsFor(m, look.jump !== undefined),
  })
  const tw = Math.ceil(BOX_W * 1.1)
  const th = BOX_H
  const ox = (tw - blob.width) / 2
  const oy = th - blob.height
  const layers = blob.layers.map(l => ({ ...l, left: l.left + ox, top: l.top + oy }))
  // 目の行は体のまん中にそろえる（右はしの「…」「?」「z」のぶん、少し左へ）
  const eyesLeft = ox + (blob.width - face.line.length) / 2 + 0.5
  const eyesTop = oy + blob.eyesTop - 0.5 + face.dy
  const texts: [number, number, string][] = [
    [eyesLeft, eyesTop, face.line],
    [eyesLeft + face.mouthAt, eyesTop + 0.62, face.mouth],
  ]
  return { tw, th, layers, texts, bottom: face.bottom, right: face.right }
}

// 歩く顔の今の位置と、描ける広さ（最後の描画で分かったもの）
const roam: { walker: Walker; room: Room } = {
  walker: newWalker(),
  room: { cols: 40, rows: 6 },
}

// 表情と視線の写し。毎コマ・毎打鍵で状態を読みにいかないために持つ
// （書くのはこのモジュールだけなので、書くときに一緒に更新する）
const live: {
  mood: Mood
  gaze: number
  clockMs: number
  lastKeyMs: number
  lastFrame: string
  frame?: { cancel: () => void }
  // 予約したコマが来るはずの時刻。大きく過ぎていたら途切れたとみなして予約し直す
  frameDue: number
  asleep: boolean
} = { mood: 'neutral', gaze: 0, clockMs: 0, lastKeyMs: 0, lastFrame: '', frameDue: 0, asleep: false }

// ---------------------------------------------------------------- ふるまい
// カーソルに気づいたときの態度
type Attitude = 'chase' | 'flee' | 'ignore'

const act: {
  attention?: { attitude: Attitude; lookX: number; untilMs: number }
  dash?: { targetRight: number; targetBottom: number; untilMs: number }
  drag?: { right: number; bottom: number }
  joyUntil: number
  joyBefore?: Mood
  // 高く飛んで落ちる：t0 は飛び始めた時刻、height は飛ぶ高さ（行）
  hop?: { t0: number; height: number }
} = { joyUntil: 0 }

// ---- 高く飛んで落ちる
// かがむ → 跳ぶ（空中で縦に伸びる） → 着地でつぶれる → 元に戻る
const HOP_CROUCH_MS = 220
const HOP_AIR_MS = 820
const HOP_LAND_MS = 260
const HOP_MS = HOP_CROUCH_MS + HOP_AIR_MS + HOP_LAND_MS
// 跳んでいる間だけ、コマを細かくする
const HOP_TICK_MS = 60
// 1 コマごとに飛び始める確率（休んでいるコマは 0.25 秒ごとなので、休んでいれば 1 分に 1 回ほど）
const HOP_CHANCE = 0.004

// 飛び始めてから t ミリ秒の、浮いている高さ（行）と伸び縮み（+1 つぶれる … -1 伸びる）。終わったら undefined
export function hopPose(t: number, height: number): { jump: number; squash: number } | undefined {
  if (t < 0 || t >= HOP_MS) return undefined
  if (t < HOP_CROUCH_MS) return { jump: 0, squash: Math.sin((t / HOP_CROUCH_MS) * (Math.PI / 2)) }
  const a = t - HOP_CROUCH_MS
  if (a < HOP_AIR_MS) {
    const p = a / HOP_AIR_MS
    // 放物線：まん中でいちばん高い。上りは強く伸び、てっぺんで丸に戻り、落ちながらまた少し伸びる
    return { jump: 4 * height * p * (1 - p), squash: p < 0.5 ? -1 + p * 1.6 : -0.2 - (p - 0.5) * 1.2 }
  }
  const q = (a - HOP_AIR_MS) / HOP_LAND_MS
  return { jump: 0, squash: Math.sin(q * Math.PI) }
}

export function pickAttitude(r: number): Attitude {
  return r < 0.45 ? 'chase' : r < 0.7 ? 'flee' : 'ignore'
}

// 今のふるまいから、歩き方の上書きを決める
function steering(): Steer | undefined {
  const w = roam.walker
  if (act.drag !== undefined) {
    return { targetRight: act.drag.right, targetBottom: act.drag.bottom, speed: 99 }
  }
  if (act.hop !== undefined) return { targetRight: w.right, targetBottom: w.bottom, speed: 0 }
  if (act.dash !== undefined) {
    return { targetRight: act.dash.targetRight, targetBottom: act.dash.targetBottom, speed: 1.1 }
  }
  return undefined
}

// 今のふるまいから、目の上書きを決める
function currentLook(): Look {
  const ms = live.clockMs
  if (act.drag !== undefined) return { eyes: ['>', '<'] }
  if (act.hop !== undefined) {
    const pose = hopPose(ms - act.hop.t0, act.hop.height)
    if (pose !== undefined) return { eyes: ['●', '●'], pos: 0.5, jump: pose.jump, squash: pose.squash }
  }
  if (act.joyUntil > ms) return { jump: Math.abs(Math.sin(ms / 140)) * 0.9 }
  if (act.attention !== undefined) {
    const a = act.attention
    if (a.attitude === 'chase') return { eyes: ['●', '●'], pos: a.lookX }
    if (a.attitude === 'flee') return { eyes: ['◎', '◎'], pos: 1 - a.lookX }
    return { pos: a.lookX < 0.5 ? 1 : 0 }
  }
  if (live.mood === 'typing') {
    // 3.5 秒ごとに 0.8 秒だけ、顔を上げてこちらを見る
    const glance = ms % 3500 < 800
    return glance ? { eyes: ['●', '●'], pos: 0.5, dy: -0.1 } : { eyes: ['●', '●'], dy: 0.22 }
  }
  if (live.mood === 'thinking') return { eyes: ['●', '●'], pos: 0.8, dy: -0.22 }
  return {}
}

const STALL_MS = 1500
const KEEPALIVE_MS = 3000

function frameKey(m: Mood, g: number): string {
  const f = edgeFace(m, g, live.clockMs, roam.walker, currentLook())
  // 見た目に出ない差（1/20 セル未満）は同じコマとみなす
  // 輪郭の伸び縮み（wave）と手描きのゆらぎ（0.6 秒ごと）も、コマが変わる理由に入れる
  return `${f.line}|${Math.round(f.bottom * 20)}|${Math.round(f.right * 20)}|${f.dy}|${Math.round(f.wave * 8)}|${Math.floor(live.clockMs / 600)}|${m}`
}

// 次のコマを予約する。止まっていれば動かし始める
function kick($: EngineInterface): void {
  if (live.frame !== undefined) {
    // 予約したコマが来ないまま時間が過ぎていたら、途切れたとみなして予約し直す
    if (Date.now() < live.frameDue + STALL_MS) return
    live.frame.cancel()
    live.frame = undefined
  }
  const w = roam.walker
  const busy = act.drag !== undefined || act.joyUntil > live.clockMs
  const delay =
    act.hop !== undefined ? HOP_TICK_MS : w.dir !== 0 || busy || live.mood === 'typing' ? TICK_MS : REST_TICK_MS
  live.frameDue = Date.now() + delay
  live.frame = $.clock.after(delay, () => {
    live.frame = undefined
    live.clockMs += delay
    void frame($)
  })
}

async function frame($: EngineInterface): Promise<void> {
  try {
    await drawFrame($)
  } finally {
    // 途中で失敗しても、次のコマは必ず予約する（うとうと中で隅に着いたときだけ止まる）
    live.asleep = live.mood === 'sleepy' && roam.walker.dir === 0
    if (!live.asleep) kick($)
  }
}

async function drawFrame($: EngineInterface): Promise<void> {
  // 手が止まって TYPING_REST_MS たったら入力前の表情に戻る（打鍵ごとのタイマーは使わない）
  if (live.mood === 'typing' && live.clockMs - live.lastKeyMs >= TYPING_REST_MS) {
    await stopTyping($)
  }
  const ms = live.clockMs
  // ふるまいの終わり
  if (act.joyUntil !== 0 && ms >= act.joyUntil) {
    act.joyUntil = 0
    const back = act.joyBefore ?? 'neutral'
    act.joyBefore = undefined
    if (live.mood === 'happy') await setMood($, back)
  }
  if (act.attention !== undefined && ms >= act.attention.untilMs) act.attention = undefined
  if (act.dash !== undefined && ms >= act.dash.untilMs) act.dash = undefined
  if (act.hop !== undefined && ms - act.hop.t0 >= HOP_MS) act.hop = undefined

  // たまに、立ち止まっているときに高く飛んで落ちる（入力中・うとうと中・作業中・さわられている間はしない）
  const calm = live.mood !== 'typing' && live.mood !== 'sleepy' && live.mood !== 'working'
  const free =
    act.hop === undefined && act.drag === undefined && act.attention === undefined && act.dash === undefined && act.joyUntil === 0
  if (calm && free && roam.walker.dir === 0 && Math.random() < HOP_CHANCE) {
    const { maxBottom } = roomLimits(roam.room)
    // 2.5〜4 行。上のふちを越えない高さまで
    const height = Math.min(2.5 + Math.random() * 1.5, Math.max(0, maxBottom - roam.walker.bottom))
    if (height >= 1) act.hop = { t0: ms, height }
  }

  roam.walker = stepWalker(roam.walker, roam.room, live.mood, live.gaze, Math.random, steering())

  const key = frameKey(live.mood, live.gaze)
  if (key !== live.lastFrame) {
    live.lastFrame = key
    await update($, tick, () => live.clockMs % 1_000_000_000)
  }
}

// ---------------------------------------------------------------- フック

async function setMood($: EngineInterface, next: Mood): Promise<void> {
  if (live.mood === next) return
  live.mood = next
  live.asleep = false
  await update($, mood, () => next)
  kick($)
}

async function setGaze($: EngineInterface, next: number): Promise<void> {
  if (live.gaze === next) return
  live.gaze = next
  await update($, gaze, () => next)
}

// 入力中の状態。before は入力が始まる前の表情で、手が止まったらこれに戻す
const typing: { before?: Mood } = {}

async function stopTyping($: EngineInterface): Promise<void> {
  const back = typing.before ?? 'neutral'
  typing.before = undefined
  if (live.mood === 'typing') await setMood($, back)
}

const clientBroken = { value: false }

export const register: Register = on => {
  let keepalive: { cancel: () => void } | undefined
  let idle: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    // 読み込み直しでも、保存されている表情から続ける
    live.mood = await read($, mood)
    live.gaze = await read($, gaze)
    live.frame?.cancel()
    live.frame = undefined
    kick($)
    // 見張り：コマ送りがどこかで途切れても、数秒で動き出す
    keepalive?.cancel()
    keepalive = $.clock.every(KEEPALIVE_MS, () => {
      if (!live.asleep) kick($)
    })
    return next(e)
  })

  on('prompt.edit', async ($, e, next) => {
    const result = await next(e)
    if (result.text.length === 0) {
      await stopTyping($)
      return result
    }
    live.lastKeyMs = live.clockMs
    if (live.mood !== 'typing') {
      typing.before = live.mood
      idle?.cancel()
      await setMood($, 'typing')
    }
    // 打った文字を目で追う：1行ぶん（約40文字）で左から右へ
    await setGaze($, Math.round(((result.cursor % 40) / 40) * GAZE_STEPS))
    return result
  })

  on('prompt.change', async ($, e, next) => {
    const result = await next(e)
    if (e.text.length === 0) await stopTyping($)
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      idle?.cancel()
      typing.before = undefined
      await setMood($, 'thinking')
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    await setMood($, 'working')
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result

    const m: Mood =
      e.reason === 'error'
        ? 'error'
        : e.reason === 'refusal'
          ? 'sorry'
          : e.reason === 'aborted'
            ? 'surprised'
            : classify(e.answer)
    await setMood($, m)

    idle?.cancel()
    idle = $.clock.after(IDLE_MS, () => {
      void setMood($, 'sleepy')
    })
    return result
  })

  // さわれる部品が読み込めない・描けないときは、自前の描画に戻す（クリックには反応しない）
  on('ui.fault', async ($, e, next) => {
    if (e.module.endsWith('face-touch.tsx') && !clientBroken.value) {
      clientBroken.value = true
      $.ui.toast('mood-face: 顔のさわれる部分が動かなかったので、ふつうの表示に戻しました')
      await update($, tick, n => n + 1)
    }
    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    if (e.module !== 'hooks/face-touch.tsx' && !e.module.endsWith('face-touch.tsx')) return next(e)
    const d = e.data as { t?: string; x?: number; y?: number; right?: number; bottom?: number }
    const ms = live.clockMs
    const w = roam.walker
    switch (d.t) {
      case 'enter': {
        const attitude = pickAttitude(Math.random())
        act.attention = { attitude, lookX: d.x ?? 0.5, untilMs: ms + 3000 }
        break
      }
      case 'look':
        if (act.attention !== undefined) {
          act.attention = { ...act.attention, lookX: d.x ?? 0.5, untilMs: ms + 3000 }
        }
        break
      case 'leave': {
        const a = act.attention
        if (a === undefined || a.attitude === 'ignore') break
        // カーソルが出ていった向き（右へ出た = +1、上へ出た = -1）
        const x = d.x ?? 0.5
        const y = d.y ?? 0.5
        const ex = x >= 1 ? 1 : x <= 0 ? -1 : 0
        const ey = y >= 1 ? 1 : y <= 0 ? -1 : 0
        const sx = ex === 0 && ey === 0 ? (x < 0.5 ? -1 : 1) : ex
        // 追いかける：同じ向きへ。逃げる：反対へ
        const k = a.attitude === 'chase' ? 1 : -1
        act.dash = {
          targetRight: w.right - k * sx * (8 + Math.random() * 8),
          targetBottom: w.bottom - k * ey * (2 + Math.random() * 3),
          untilMs: ms + 2500,
        }
        act.attention = { ...a, untilMs: ms + 1500 }
        break
      }
      case 'click':
        act.hop = undefined
        // クリックされると喜ぶ
        if (act.joyUntil === 0) act.joyBefore = live.mood === 'happy' ? undefined : live.mood
        act.joyUntil = ms + 2500
        act.attention = undefined
        await setMood($, 'happy')
        break
      case 'drag':
        act.hop = undefined
        // 行き先は塊が送ってくる（何度届いても同じ所）
        act.drag = { right: d.right ?? w.right, bottom: d.bottom ?? w.bottom }
        act.dash = undefined
        break
      case 'drop': {
        // 離した所にそのまま置く（画面の外へは出さない）
        const { maxRight, maxBottom } = roomLimits(roam.room)
        const right = Math.min(Math.max(act.drag?.right ?? w.right, 0), maxRight)
        const bottom = Math.min(Math.max(act.drag?.bottom ?? w.bottom, MIN_BOTTOM), maxBottom)
        act.drag = undefined
        roam.walker = { ...roam.walker, right, bottom, targetRight: right, targetBottom: bottom, restTicks: 12, dir: 0 }
        break
      }
    }
    kick($)
    return next(e)
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    if (e.props.floatRows < BOX_H) return next(e)
    roam.room = { cols: e.props.floatColumns, rows: e.props.floatRows }
    const { Box, Text } = $.ui.resolve(e)
    const m = await read($, mood)
    const { line, bottom, right, wave, dy } = edgeFace(m, await read($, gaze), await read($, tick), roam.walker, currentLook())

    if (e.surface === 'terminal') {
      // ターミナルは色の透明度も細かい位置も描けないので、文字の顔のまま
      return (
        <Box width={0} height={1}>
          <Box position="absolute" anchor="above" right={right} bottom={bottom} borderStyle="round" borderColor={EYE[m]} backgroundColor={BG} paddingX={1}>
            <Text color={EYE[m]} bold>
              {line}
            </Text>
          </Box>
        </Box>
      )
    }

    const ms = await read($, tick)
    const { tw, th, layers, texts } = edgeDrawing(m, await read($, gaze), ms, roam.walker, currentLook())
    // デスクトップでは、塊をさわれる部品（Client）の中で描く。描いた部分がクリックを受け取る
    if (e.surface === 'desktop' && !clientBroken.value) {
      const { Client } = $.ui.resolve(e)
      const r = (v: number) => Math.round(v * 100) / 100
      const props = {
        w: tw,
        h: th,
        strips: layers.map(l => [r(l.left), r(l.top), r(l.width), r(l.height), l.color]),
        texts: texts.map(([x, y, t]) => [r(x), r(y), t]),
        ink: INK,
        at: [r(roam.walker.right), r(roam.walker.bottom)],
      }
      return (
        <Box width={0} height={1}>
          <Box position="absolute" anchor="above" right={right} bottom={bottom} width={tw} height={th}>
            <Client key="face-touch" module="./face-touch.tsx" props={props} width={tw} height={th} />
          </Box>
        </Box>
      )
    }
    return (
      <Box width={0} height={1}>
        <Box position="absolute" anchor="above" right={right} bottom={bottom} width={tw} height={th}>
          {layers.map(l => (
            <Box
              position="absolute"
              left={l.left}
              top={l.top}
              width={l.width}
              height={l.height}
              backgroundColor={l.color}
            />
          ))}
          {texts.map(([x, y, t]) => (
            <Box position="absolute" left={x} top={y}>
              <Text color={INK}>{t}</Text>
            </Box>
          ))}
        </Box>
      </Box>
    )
  })
}

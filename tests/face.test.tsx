import type { PromptEditInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { classify, edgeFace, hopPose, newWalker, pickAttitude, stepWalker } from '../hooks/register'

const EDGE = {
  plugin: '*',
  component: 'BesidePrompt',
  surface: 'desktop',
  props: { maxColumns: 20, floatRows: 20, floatColumns: 80, isWorking: false, view: {} },
} as const

// ふちの塊（デスクトップ）の描画をまるごと文字列で
async function drawEdge($: Parameters<TestBody>[0]): Promise<string> {
  const ui = await $.ui.mount(EDGE)
  const drawn = JSON.stringify(await ui.drawn({ in: 'face-touch' }))
  await ui.unmount()
  return drawn
}

test('返答の文から表情を選ぶ', async () => {
  expect(classify('実装が完了しました！テストも通りました。')).toBe('happy')
  expect(classify('申し訳ありません、そのファイルは見つかりませんでした。')).toBe('sorry')
  expect(classify('どちらの方式で進めますか？')).toBe('curious')
  expect(classify('なんと、実はこの関数は使われていませんでした。')).toBe('surprised')
  expect(classify('おそらく原因はキャッシュかもしれません。')).toBe('thinking')
  expect(classify('ファイルは src にあります。')).toBe('neutral')
  // ただの報告は「うれしい」にしない
  expect(classify('README を確認しました。')).toBe('neutral')
  expect(classify('2 か所を修正しました。')).toBe('neutral')
})

test('ターンの流れで表情が変わり、ふちの塊に出る', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  // 5分後の「うとうと」はこのテストでは起こさない
  on('clock.after', () => {
    throw new Error('timer held in test')
  })
  on('clock.every', () => {
    throw new Error('timer held in test')
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.turn.start({ text: 'hi', turnId: 't1' })

  // かんがえ中は「…」を浮かべる
  expect(await drawEdge($)).toContain('…')

  await $.turn.complete({
    turnId: 't1',
    answer: '完了しました！',
    durationMs: 10,
    isAborted: false,
    reason: 'answer',
  })

  // 返答を受けると「かんがえ中」の「…」が消え、うれしい顔（笑った口）になる
  const after = await drawEdge($)
  expect(after).not.toContain('…')
  expect(after).toContain('‿')
})

test('入力中は入力欄を見て、消すと元の表情に戻る', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.after', () => {
    throw new Error('timer held in test')
  })
  on('clock.every', () => {
    throw new Error('timer held in test')
  })
  on('prompt.edit', (_, e) => {
    const text = e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end)
    return { text, cursor: e.start + e.inputText.length }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const calm = await drawEdge($)
  const origin = { kind: 'composer' } as const
  // テスト用の $ は prompt.edit を型に持たないが、実行時には打鍵として届く
  const prompt = $.prompt as unknown as { edit: (e: PromptEditInput) => Promise<unknown> }

  await prompt.edit({ origin, text: '', cursor: 0, start: 0, end: 0, inputText: 'こんにちは' })
  // 入力中は目が入力欄のほうへ動き、塊の弾み方も変わる
  expect(await drawEdge($)).not.toBe(calm)

  await prompt.edit({ origin, text: 'こんにちは', cursor: 5, start: 0, end: 5, inputText: '' })
  expect(await drawEdge($)).toBe(calm)
})

test('ふちの顔：入力中は左を見て、文字が進むと右へ。沈んでも隠れない', async () => {
  const start = edgeFace('typing', 0, 1)
  const end = edgeFace('typing', 6, 1)
  expect(start.line.indexOf('◒')).toBe(0)
  expect(end.line.indexOf('◒')).toBe(3)
  for (let t = 0; t < 200; t++) {
    expect(edgeFace('typing', 0, t).bottom).toBeGreaterThan(0)
  }
  expect(edgeFace('happy', 0, 1).line).toContain('^ ^')
})

test('入力欄のふちに顔が乗る', async ($, on) => {
  const ui = await $.ui.mount({
    plugin: '*',
    component: 'BesidePrompt',
    surface: 'desktop',
    props: { maxColumns: 20, floatRows: 6, floatColumns: 80, isWorking: false, view: {} },
  })
  // 塊と目は、さわれる部品（Client）の中で描かれる
  const drawn = JSON.stringify(await ui.drawn({ in: 'face-touch' }))
  expect(drawn).toContain('•  •')
  await ui.unmount()
})

test('歩く顔は画面の中に収まり、入力中は入力欄の上へ来る', async () => {
  const room = { cols: 60, rows: 10 }
  let w = newWalker()
  let seed = 1
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 2000; i++) {
    w = stepWalker(w, room, 'neutral', 0, random)
    expect(w.right).toBeGreaterThanOrEqual(0)
    expect(w.right).toBeLessThanOrEqual(room.cols - 11)
    expect(w.bottom).toBeGreaterThan(0)
    expect(w.bottom).toBeLessThanOrEqual(room.rows - 3)
  }
  for (let i = 0; i < 200; i++) w = stepWalker(w, room, 'typing', 0, random)
  const left = w.right
  for (let i = 0; i < 200; i++) w = stepWalker(w, room, 'typing', 6, random)
  // 文字が進むと右へ（right が小さくなる）
  expect(w.right).toBeLessThan(left)
  expect(w.bottom).toBeLessThan(1)
})


test('塊をクリックすると喜ぶ', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.after', () => {
    throw new Error('timer held in test')
  })
  on('clock.every', () => {
    throw new Error('timer held in test')
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const edge = await $.ui.mount(EDGE)
  // 見えないさわれる領域でクリック（押して、その場で離す）
  await edge.pointer({ type: 'down', x: 3, y: 1 })
  await edge.pointer({ type: 'up', x: 3, y: 1 })
  await edge.unmount()

  // 笑った口になる
  expect(await drawEdge($)).toContain('‿')
})

test('カーソルへの態度は、追う・逃げる・気にしないのどれか', async () => {
  expect(pickAttitude(0.1)).toBe('chase')
  expect(pickAttitude(0.6)).toBe('flee')
  expect(pickAttitude(0.9)).toBe('ignore')
})

test('高く飛ぶ：かがんで、まん中でいちばん高く、着地して終わる', async () => {
  expect(hopPose(100, 3)?.jump).toBe(0)
  expect(hopPose(100, 3)?.squash).toBeGreaterThan(0)
  const top = hopPose(220 + 410, 3)
  expect(Math.abs((top?.jump ?? 0) - 3)).toBeLessThan(0.05)
  expect(hopPose(220 + 200, 3)?.squash).toBeLessThan(0)
  expect(hopPose(220 + 820 + 100, 3)?.jump).toBe(0)
  expect(hopPose(5000, 3)).toBeUndefined()
})

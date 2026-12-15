import type { PromptEditInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { classify, edgeFace, newWalker, pickAttitude, stepWalker } from '../hooks/register'

const PANE = {
  plugin: 'mood-face',
  component: 'Pane',
  requestId: 'mood-face',
  props: {
    title: 'Face',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

test('返答の文から表情を選ぶ', async () => {
  expect(classify('実装が完了しました！テストも通りました。')).toBe('happy')
  expect(classify('申し訳ありません、そのファイルは見つかりませんでした。')).toBe('sorry')
  expect(classify('どちらの方式で進めますか？')).toBe('curious')
  expect(classify('なんと、実はこの関数は使われていませんでした。')).toBe('surprised')
  expect(classify('おそらく原因はキャッシュかもしれません。')).toBe('thinking')
  expect(classify('ファイルは src にあります。')).toBe('neutral')
})

test('ターンの流れで表情が変わり、パネルに出る', async ($, on) => {
  on('command.register', () => ({ value: { command: 'face' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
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

  const first = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await first.find({ type: 'Text' }))?.text).toBe('かんがえ中…')
  await first.unmount()

  await $.turn.complete({
    turnId: 't1',
    answer: '完了しました！',
    durationMs: 10,
    isAborted: false,
    reason: 'answer',
  })

  for (const surface of ['desktop', 'terminal', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /うれしい/ }))?.text).toBe('うれしい')
    await ui.unmount()
  }
})

test('入力中は入力欄を見て、消すと元の表情に戻る', async ($, on) => {
  on('command.register', () => ({ value: { command: 'face' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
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
  const origin = { kind: 'composer' } as const
  // テスト用の $ は prompt.edit を型に持たないが、実行時には打鍵として届く
  const prompt = $.prompt as unknown as { edit: (e: PromptEditInput) => Promise<unknown> }

  await prompt.edit({ origin, text: '', cursor: 0, start: 0, end: 0, inputText: 'こんにちは' })
  const typing = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await typing.find({ type: 'Text' }))?.text).toBe('みてるよ')
  await typing.unmount()

  await prompt.edit({ origin, text: 'こんにちは', cursor: 5, start: 0, end: 5, inputText: '' })
  const back = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await back.find({ type: 'Text' }))?.text).toBe('ふつう')
  await back.unmount()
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
  expect(drawn).toContain('● ●')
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

const EDGE = {
  plugin: '*',
  component: 'BesidePrompt',
  surface: 'desktop',
  props: { maxColumns: 20, floatRows: 20, floatColumns: 80, isWorking: false, view: {} },
} as const

test('塊をクリックすると喜ぶ', async ($, on) => {
  on('command.register', () => ({ value: { command: 'face' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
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

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.find({ type: 'Text' }))?.text).toBe('うれしい')
  await pane.unmount()
})

test('カーソルへの態度は、追う・逃げる・気にしないのどれか', async () => {
  expect(pickAttitude(0.1)).toBe('chase')
  expect(pickAttitude(0.6)).toBe('flee')
  expect(pickAttitude(0.9)).toBe('ignore')
})

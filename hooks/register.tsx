import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mood } from '../types'

const PANE = 'mood-face'
const TITLE = 'Face'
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
    pattern:
      /完了|できました|しました|成功|通りました|おめでとう|いいですね|素晴らしい|よかった|うれしい|嬉しい|楽しい|done|success|passed|great|nice|awesome|glad|✅|🎉/gi,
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

const LABEL: Record<Mood, string> = {
  neutral: 'ふつう',
  happy: 'うれしい',
  thinking: 'かんがえ中…',
  working: 'さぎょう中',
  surprised: 'おどろき',
  sorry: 'しょんぼり',
  error: 'エラー',
  curious: 'しつもん',
  sleepy: 'うとうと',
  typing: 'みてるよ',
}

const L = 85
const R = 155
const Y = 92

function eyes(m: Mood, c: string, g: number): string {
  const stroke = `stroke="${c}" stroke-width="9" stroke-linecap="round" fill="none"`
  switch (m) {
    case 'happy':
      return [L, R]
        .map(x => `<path d="M${x - 15} ${Y + 6} Q${x} ${Y - 18} ${x + 15} ${Y + 6}" ${stroke}/>`)
        .join('')
    case 'thinking':
      return (
        [L, R]
          .map(
            x =>
              `<ellipse cx="${x + 8}" cy="${Y - 10}" rx="12" ry="17" fill="${c}"/>`,
          )
          .join('') +
        [0, 1, 2]
          .map(
            i =>
              `<circle cx="${180 + i * 14}" cy="140" r="4" fill="${c}" opacity="0.2"><animate attributeName="opacity" values="0.2;1;0.2" dur="1.2s" begin="${i * 0.2}s" repeatCount="indefinite"/></circle>`,
          )
          .join('')
      )
    case 'working':
      return `<g><animateTransform attributeName="transform" type="translate" values="-6 0;6 0;-6 0" dur="2.4s" repeatCount="indefinite"/>${[L, R]
        .map(x => `<rect x="${x - 15}" y="${Y - 6}" width="30" height="12" rx="6" fill="${c}"/>`)
        .join('')}</g>`
    case 'surprised':
      return [L, R]
        .map(
          x =>
            `<circle cx="${x}" cy="${Y}" r="20" stroke="${c}" stroke-width="7" fill="none"/><circle cx="${x}" cy="${Y}" r="6" fill="${c}"/>`,
        )
        .join('')
    case 'sorry':
      return ([
        [L, -20],
        [R, 20],
      ] as const)
        .map(
          ([x, deg]) =>
            `<clipPath id="droop${x}"><rect x="${x - 30}" y="${Y - 5}" width="60" height="45" transform="rotate(${deg} ${x} ${Y})"/></clipPath><ellipse cx="${x}" cy="${Y + 6}" rx="13" ry="16" fill="${c}" clip-path="url(#droop${x})"/>`,
        )
        .join('')
    case 'error':
      return [L, R]
        .map(
          x =>
            `<path d="M${x - 13} ${Y - 13} L${x + 13} ${Y + 13} M${x + 13} ${Y - 13} L${x - 13} ${Y + 13}" ${stroke}/>`,
        )
        .join('')
    case 'curious':
      return (
        `<ellipse cx="${L}" cy="${Y}" rx="14" ry="20" fill="${c}"/>` +
        `<ellipse cx="${R}" cy="${Y + 2}" rx="11" ry="14" fill="${c}"/>` +
        `<text x="198" y="70" font-size="34" font-weight="700" font-family="sans-serif" fill="${c}">?</text>`
      )
    case 'sleepy':
      return (
        [L, R].map(x => `<path d="M${x - 14} ${Y + 4} L${x + 14} ${Y + 4}" ${stroke}/>`).join('') +
        `<text x="190" y="62" font-size="22" font-weight="700" font-family="sans-serif" fill="${c}" opacity="0.8">z<animate attributeName="opacity" values="0;0.8;0" dur="2.5s" repeatCount="indefinite"/></text>`
      )
    case 'typing': {
      // 左下（入力欄の方）を見ながら、文字が増えると視線が右へ流れる
      const dx = -14 + (g / GAZE_STEPS) * 18
      return [L, R]
        .map(
          x =>
            `<ellipse cx="${x + dx}" cy="${Y + 16}" rx="13" ry="16" fill="${c}"><animate attributeName="ry" values="16;16;2;16" keyTimes="0;0.9;0.95;1" dur="5s" repeatCount="indefinite"/></ellipse>`,
        )
        .join('')
    }
    case 'neutral':
    default:
      return [L, R]
        .map(
          x =>
            `<ellipse cx="${x}" cy="${Y}" rx="14" ry="20" fill="${c}"><animate attributeName="ry" values="20;20;2;20" keyTimes="0;0.93;0.96;1" dur="4.5s" repeatCount="indefinite"/></ellipse>`,
        )
        .join('')
  }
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

const EASE = 'keyTimes="0;0.5;1" calcMode="spline" keySplines="0.45 0 0.55 1;0.45 0 0.55 1"'

// 柔らかい塊の輪郭：下がややふっくらした丸み
const BLOB = 'M120 12 C186 12 228 50 228 102 C228 152 190 178 120 178 C50 178 12 152 12 102 C12 50 54 12 120 12 Z'

// 光沢はグラデーションと半透明の図形だけで作る（ぼかしフィルターは毎コマ重いので使わない）
function blobDefs(c: string): string {
  return (
    '<defs>' +
    // 本体：表情の色をうすく溶かした明るい色。上ほど白っぽく、下ほど色が濃い
    `<radialGradient id="body" cx="0.42" cy="0.3" r="0.85"><stop offset="0" stop-color="${bodyTop(c)}"/><stop offset="1" stop-color="${bodyBottom(c)}"/></radialGradient>` +
    // 影：中心が濃く、ふちが消える
    '<radialGradient id="shadow"><stop offset="0" stop-color="#000" stop-opacity="0.32"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>' +
    '</defs>'
  )
}

export function faceSvg(m: Mood, g: number): string {
  const { dur, amp } = FLOAT[m]
  const c = EYE[m]
  // 顔全体が上下にふわふわ、少し遅れて目も漂い、かすかに傾く
  const bob = `<animateTransform attributeName="transform" type="translate" values="0 ${amp};0 ${-amp};0 ${amp}" ${EASE} dur="${dur}s" repeatCount="indefinite"/>`
  const sway = `<animateTransform attributeName="transform" type="rotate" values="-1.5 120 100;1.5 120 100;-1.5 120 100" ${EASE} dur="${dur * 1.7}s" repeatCount="indefinite"/>`
  const drift = `<animateTransform attributeName="transform" type="translate" values="${-amp / 2} ${-amp / 3};${amp / 2} ${amp / 3};${-amp / 2} ${-amp / 3}" ${EASE} dur="${dur * 1.3}s" repeatCount="indefinite"/>`
  // ぷにっと：下がったときに横へつぶれ、上がるときに縦へ伸びる（足もとを支点に）
  const k = Math.min(0.06, amp / 120)
  const squash = `<animateTransform attributeName="transform" type="scale" values="${1 + k} ${1 - k};${1 - k * 0.6} ${1 + k * 0.8};${1 + k} ${1 - k}" ${EASE} dur="${dur}s" repeatCount="indefinite"/>`
  // 影：顔が上がると小さく薄く
  const shadow = `<ellipse cx="120" cy="204" rx="78" ry="9" fill="url(#shadow)"><animate attributeName="rx" values="80;64;80" ${EASE} dur="${dur}s" repeatCount="indefinite"/></ellipse>`

  const body =
    `<path d="${BLOB}" fill="url(#body)"/>` +
    // ふちの細い線（明るい背景でも輪郭が溶けないように）
    `<path d="${BLOB}" fill="none" stroke="${EYE_DARK}" stroke-opacity="0.12" stroke-width="2"/>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -10 240 226" width="240" height="226">${blobDefs(c)}${shadow}` +
    `<g>${bob}<g>${sway}<g transform="translate(120 178)"><g>${squash}<g transform="translate(-120 -178)">` +
    `${body}<g>${drift}${eyes(m, EYE_DARK, g)}</g>` +
    '</g></g></g></g></g></svg>'
  )
}

// ターミナル（Svgが無い面）向けの文字の目
const TEXT_EYES: Record<Mood, string> = {
  neutral: '●   ●',
  happy: '^   ^',
  thinking: ' •   • …',
  working: '▬   ▬',
  surprised: '◎   ◎',
  sorry: '╥   ╥',
  error: '×   ×',
  curious: '●   •  ?',
  sleepy: '–   –  z',
  typing: '◉   ◉ ↙',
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

const BLINKS: ReadonlySet<Mood> = new Set(['neutral', 'curious', 'typing', 'surprised'])

// 顔の箱の大きさ（セル）
const BOX_W = 12
const BOX_H = 4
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
// 読む・追いかける・ドラッグなど、ふだんの歩き方を上書きするときの行き先と速さ
export type Steer = { targetRight: number; targetBottom: number; speed: number }

export function roomLimits(room: Room): { maxRight: number; maxBottom: number } {
  return {
    maxRight: Math.max(0, room.cols - BOX_W - 1),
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
export type Look = { eyes?: [string, string]; pos?: number; jump?: number; dy?: number }

export function edgeFace(
  m: Mood,
  g: number,
  ms: number,
  w: Walker = newWalker(),
  look: Look = {},
): { line: string; bottom: number; right: number; wave: number; dy: number } {
  const { dur, amp } = FLOAT[m]
  // ふわふわ：sin 波で上下（セル単位）。歩いているときは少し弾む。
  // うとうと中は止まって眠る（コマ送りも止める）
  const wave = m === 'sleepy' ? -1 : Math.sin((ms / (dur * 1000)) * Math.PI * 2)
  const hop = (w.dir !== 0 ? Math.abs(Math.sin(ms / 180)) * 0.35 : 0) + (look.jump ?? 0)
  const bottom = Math.max(MIN_BOTTOM, w.bottom + (wave + 1) * (amp / 26) + hop)

  // まばたき：4.5 秒に 1 回、1 コマだけ
  const blink = BLINKS.has(m) && ms % 4500 >= 4500 - REST_TICK_MS
  const [a, b] = blink && look.eyes === undefined ? ['–', '–'] : (look.eyes ?? EDGE_EYES[m])

  // 視線：入力中は左（入力欄の打ち始め）から右へ、歩くときは進む向き
  const slots = 4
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
  const eyes = `${a} ${b}`
  const line = ' '.repeat(pos) + eyes + ' '.repeat(slots - 1 - pos) + extra
  return { line, bottom, right: w.right, wave, dy: look.dy ?? 0 }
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
const STRIPS = 14

// 塊の輪郭：細い横帯を重ね、帯の幅を丸い輪郭（下がややふっくら）に沿わせる
export function blobLayers(m: Mood, wave: number): { width: number; height: number; layers: Layer[]; eyesTop: number } {
  // ぷにっと：下がったとき（wave = 1）に横へつぶれ、上がるときに縦へ伸びる
  const k = Math.min(0.07, FLOAT[m].amp / 100) * wave
  const width = BOX_W * (1 + k)
  const height = BOX_H * (1 - k)
  const c = EYE[m]
  const step = height / STRIPS
  const layers: Layer[] = []

  for (let i = 0; i < STRIPS; i++) {
    const t = (i + 0.5) / STRIPS
    // 中心をやや下にずらした超楕円：上はすぼまり、下はふっくら
    const d = Math.abs((t - 0.56) / (t < 0.56 ? 0.56 : 0.44))
    const half = Math.pow(Math.max(0, 1 - Math.pow(d, 2.6)), 1 / 2.6)
    const w = Math.max(0.6, width * half)
    // 上ほど白っぽく、下ほど表情の色が濃い
    layers.push({ left: (width - w) / 2, top: i * step, width: w, height: step + 0.04, color: mix(bodyTop(c), bodyBottom(c), t) })
  }

  return { width, height, layers, eyesTop: height * 0.5 }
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
// 読む：横へ少しずつ進み、行の終わりで左へ戻って次の行へ
const LINE_MS = 3200
const READ_SPAN = 16
// カーソルに気づいたときの態度
type Attitude = 'chase' | 'flee' | 'ignore'

const act: {
  read?: { startRight: number; startBottom: number; t0: number; untilMs: number }
  attention?: { attitude: Attitude; lookX: number; untilMs: number }
  dash?: { targetRight: number; targetBottom: number; untilMs: number }
  drag?: { dx: number; dy: number }
  joyUntil: number
  joyBefore?: Mood
} = { joyUntil: 0 }

export function pickAttitude(r: number): Attitude {
  return r < 0.45 ? 'chase' : r < 0.7 ? 'flee' : 'ignore'
}

function startReading(ms: number): void {
  const w = roam.walker
  const { maxRight, maxBottom } = roomLimits(roam.room)
  act.read = {
    // 行の頭は左寄り（right が大きい）から
    startRight: Math.min(maxRight, Math.max(READ_SPAN, w.right)),
    startBottom: Math.min(maxBottom, Math.max(MIN_BOTTOM + 2, w.bottom)),
    t0: live.clockMs,
    untilMs: live.clockMs + ms,
  }
}

// 今のふるまいから、歩き方の上書きを決める
function steering(): Steer | undefined {
  const w = roam.walker
  if (act.drag !== undefined) {
    return { targetRight: w.right - act.drag.dx, targetBottom: w.bottom - act.drag.dy, speed: 99 }
  }
  if (act.dash !== undefined) {
    return { targetRight: act.dash.targetRight, targetBottom: act.dash.targetBottom, speed: 1.1 }
  }
  if (act.read !== undefined) {
    const p = (live.clockMs - act.read.t0) / LINE_MS
    const line = Math.floor(p)
    const frac = p - line
    return {
      targetRight: act.read.startRight - frac * READ_SPAN,
      targetBottom: act.read.startBottom - (line % 3) * 1.1,
      // 行を読むときはゆっくり、行の頭へ戻るときは速く
      speed: frac < 0.08 ? 1.2 : 0.2,
    }
  }
  return undefined
}

// 今のふるまいから、目の上書きを決める
function currentLook(): Look {
  const ms = live.clockMs
  if (act.drag !== undefined) return { eyes: ['>', '<'] }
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
  if (act.read !== undefined) {
    const p = (ms - act.read.t0) / LINE_MS
    return { eyes: ['●', '●'], pos: p - Math.floor(p), dy: 0.2 }
  }
  return {}
}

const STALL_MS = 1500
const KEEPALIVE_MS = 3000

function frameKey(m: Mood, g: number): string {
  const f = edgeFace(m, g, live.clockMs, roam.walker, currentLook())
  // 見た目に出ない差（1/20 セル未満）は同じコマとみなす
  return `${f.line}|${Math.round(f.bottom * 20)}|${Math.round(f.right * 20)}|${f.dy}|${m}`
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
  const busy = act.read !== undefined || act.drag !== undefined || act.joyUntil > live.clockMs
  const delay = w.dir !== 0 || busy || live.mood === 'typing' ? TICK_MS : REST_TICK_MS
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
  if (act.read !== undefined && (ms >= act.read.untilMs || live.mood === 'typing')) act.read = undefined

  // ときどき、立ち止まって文章を読む（入力中・うとうと中・作業中は読まない）
  const calm = live.mood !== 'typing' && live.mood !== 'sleepy' && live.mood !== 'working'
  const idleNow = act.read === undefined && act.attention === undefined && act.dash === undefined && act.drag === undefined
  if (calm && idleNow && roam.walker.dir === 0 && Math.random() < 0.0015) {
    startReading(5000 + Math.random() * 5000)
  }

  roam.walker = stepWalker(roam.walker, roam.room, live.mood, live.gaze, Math.random, steering())
  act.drag = act.drag === undefined ? undefined : { dx: 0, dy: 0 }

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
    await $.command.register({
      name: 'face',
      description: '表情パネルを開く',
    })
    void $.ui.open({ id: PANE, title: TITLE })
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

  on('command.run', { command: 'face' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: '表情パネルを開きました。' }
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
    // 1行ぶん（約40文字）を左から右へ読み進めるように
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
    // 返答を読んでいるように、少しのあいだ文を目で追う
    if (e.reason === 'answer' && e.answer.length > 0) startReading(Math.min(6000, 2500 + e.answer.length * 10))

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
    const d = e.data as { t?: string; x?: number; y?: number; dx?: number; dy?: number }
    const ms = live.clockMs
    const w = roam.walker
    switch (d.t) {
      case 'enter': {
        const attitude = pickAttitude(Math.random())
        act.attention = { attitude, lookX: d.x ?? 0.5, untilMs: ms + 3000 }
        act.read = undefined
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
        // クリックされると喜ぶ
        if (act.joyUntil === 0) act.joyBefore = live.mood === 'happy' ? undefined : live.mood
        act.joyUntil = ms + 2500
        act.attention = undefined
        act.read = undefined
        await setMood($, 'happy')
        break
      case 'drag':
        act.drag = { dx: d.dx ?? 0, dy: d.dy ?? 0 }
        act.read = undefined
        act.dash = undefined
        break
      case 'drop':
        act.drag = undefined
        roam.walker = { ...roam.walker, targetRight: roam.walker.right, targetBottom: roam.walker.bottom, restTicks: 12 }
        break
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

    const blob = blobLayers(m, wave)
    const eyesLeft = (blob.width - line.length) / 2
    const tw = Math.ceil(blob.width)
    const th = Math.ceil(blob.height)
    // デスクトップでは、塊をさわれる部品（Client）の中で描く。描いた部分がクリックを受け取る
    if (e.surface === 'desktop' && !clientBroken.value) {
      const { Client } = $.ui.resolve(e)
      const r = (v: number) => Math.round(v * 100) / 100
      const props = {
        w: tw,
        h: th,
        strips: blob.layers.map(l => [r(l.left), r(l.top), r(l.width), r(l.height), l.color]),
        line,
        eyesLeft: r(eyesLeft),
        eyesTop: r(blob.eyesTop - 0.5 + dy),
        eyeColor: EYE_DARK,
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
        <Box position="absolute" anchor="above" right={right} bottom={bottom} width={blob.width} height={blob.height}>
          {blob.layers.map(l => (
            <Box
              position="absolute"
              left={l.left}
              top={l.top}
              width={l.width}
              height={l.height}
              backgroundColor={l.color}
            />
          ))}
          <Box position="absolute" left={eyesLeft} top={blob.eyesTop - 0.5 + dy}>
            <Text color={EYE_DARK} bold>
              {line}
            </Text>
          </Box>
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const m = await read($, mood)
    const g = await read($, gaze)
    if (e.surface === 'terminal') {
      const { Box, Text } = $.ui.resolve(e)
      return (
        <Box flexDirection="column" alignItems="center" paddingY={1}>
          <Text bold>{TEXT_EYES[m]}</Text>
          <Text dimColor>{LABEL[m]}</Text>
        </Box>
      )
    }
    const { Box, Text, Svg } = $.ui.resolve(e)
    return (
      <Box flexDirection="column" alignItems="center" gap={1} paddingY={1}>
        <Svg source={faceSvg(m, g)} alt={`表情: ${LABEL[m]}`} width={240} height={226} isInteractive />
        <Text dimColor>{LABEL[m]}</Text>
      </Box>
    )
  })
}

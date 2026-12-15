export type Mood =
  | 'neutral'
  | 'happy'
  | 'thinking'
  | 'working'
  | 'surprised'
  | 'sorry'
  | 'error'
  | 'curious'
  | 'sleepy'
  | 'typing'

declare module 'claude-code' {
  interface PluginState {
    'mood-face': { mood: Shaped<Mood>; gaze: Shaped<number>; tick: Shaped<number> }
  }
}

import type { PitchFrame, PitchSource } from '../../core/contracts'
import type { ReferenceCue } from './referenceTone'

/**
 * 음역 테스트 검증용 가짜 목소리.
 * 방금 들려준 기준음을 따라 부르되, 정해 둔 한계 밖의 음은 내려다 못 내는 사람을 흉내 낸다.
 * URL에 pitch=mock이 있을 때만 쓴다.
 */

export interface MockSingerLimits {
  /** 낼 수 있는 최저음 */
  lowMidi: number
  /** 진성으로 낼 수 있는 최고음 */
  highMidi: number
  /** 가성으로 낼 수 있는 최고음 */
  falsettoHighMidi: number
}

export const DEFAULT_MOCK_LIMITS: MockSingerLimits = { lowMidi: 45, highMidi: 64, falsettoHighMidi: 71 }

const FRAME_MS = 20
/** 기준음이 끝나고 소리를 내기까지 걸리는 시간 */
const REACTION_MS = 250
/** 한 번에 소리를 내는 길이 */
const SING_MS = 1800
const SCOOP_MS = 100

const SILENT = { midi: null, clarity: 0, rms: 0 } as const

/** 기준음이 시작된 지 sinceCueMs가 지났을 때 가짜 목소리가 내는 소리 */
export function mockSingerFrame(
  cue: ReferenceCue | null,
  sinceCueMs: number,
  limits: MockSingerLimits,
): Pick<PitchFrame, 'midi' | 'clarity' | 'rms'> {
  if (!cue) return SILENT
  const t = sinceCueMs - cue.durationMs - REACTION_MS
  if (t < 0 || t > SING_MS) return SILENT
  const upper = cue.voice === 'falsetto' ? Math.max(limits.highMidi, limits.falsettoHighMidi) : limits.highMidi
  const wobble = Math.sin((t / 1000) * 2 * Math.PI * 5)
  if (cue.midi > upper) {
    // 닿지 못하고 한계 근처에서 흔들리는 소리
    return { midi: upper + 0.1 + wobble * 0.25, clarity: 0.6, rms: 0.2 }
  }
  if (cue.midi < limits.lowMidi) {
    // 내려가지 못하고 갈라지는 소리
    return { midi: limits.lowMidi - 0.1 + wobble * 0.25, clarity: 0.4, rms: 0.08 }
  }
  const scoop = t < SCOOP_MS ? -0.8 * (1 - t / SCOOP_MS) : 0
  return { midi: cue.midi + scoop + wobble * 0.08, clarity: 0.95, rms: 0.3 }
}

interface CueEmitter {
  onCue(listener: (cue: ReferenceCue) => void): () => void
}

export class MockRangePitchSource implements PitchSource {
  readonly kind = 'mock' as const
  private readonly cues: CueEmitter
  private readonly limits: MockSingerLimits
  private readonly now: () => number
  private handlers = new Set<(frame: PitchFrame) => void>()
  private timer: ReturnType<typeof setInterval> | null = null
  private unlisten: (() => void) | null = null
  private cue: ReferenceCue | null = null
  private cueAt = 0
  private startedAt = 0

  constructor(cues: CueEmitter, limits: MockSingerLimits = DEFAULT_MOCK_LIMITS, now: () => number = () => performance.now()) {
    this.cues = cues
    this.limits = limits
    this.now = now
  }

  async start(): Promise<void> {
    if (this.timer !== null) return
    this.startedAt = this.now()
    this.unlisten = this.cues.onCue((cue) => {
      this.cue = cue
      this.cueAt = this.now()
    })
    this.timer = setInterval(() => this.emitFrame(), FRAME_MS)
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.unlisten?.()
    this.unlisten = null
    this.cue = null
  }

  subscribe(handler: (frame: PitchFrame) => void): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  private emitFrame(): void {
    const now = this.now()
    // 음역 테스트에는 곡 시간이 없으므로 시작한 뒤 흐른 시간을 넣는다.
    const frame: PitchFrame = {
      time: (now - this.startedAt) / 1000,
      ...mockSingerFrame(this.cue, now - this.cueAt, this.limits),
    }
    for (const handler of this.handlers) handler(frame)
  }
}

import { PitchDetector } from 'pitchy'
import { hzToMidi } from '../core/music'

/**
 * 노래 목소리의 음높이 검출(순수 로직). 마이크에서 온 샘플 블록을 넣으면 초당 약 50개의 프레임이 나온다.
 * - pitchy의 McLeod 방식(MPM)으로 창(약 43ms) 하나의 기본 주파수와 선명도(clarity)를 구한다.
 * - 너무 작은 소리, 선명도가 낮은 소리(숨소리·자음), 사람 목소리 범위 밖은 "음 없음"으로 본다.
 * - 한두 프레임만 옥타브가 튀는 검출 오류는 최근 값의 중앙값과 비교해 바로잡는다.
 */

export interface PitchOptions {
  /** 분석 창 길이(샘플). 기본은 48kHz에서 2048. */
  windowSize?: number
  /** 초당 프레임 수 */
  framesPerSecond?: number
  /** 이 선명도(0~1) 미만이면 음 없음 */
  minClarity?: number
  /** 이 음량(RMS) 미만이면 음 없음 */
  minRms?: number
  /** 받아들이는 주파수 범위(Hz) */
  minHz?: number
  maxHz?: number
}

export const PITCH_DEFAULTS = {
  framesPerSecond: 50,
  minClarity: 0.88,
  minRms: 0.004,
  /** C2 부근. 낮은 남성 음역까지 */
  minHz: 65,
  /** C6 부근. 높은 가성까지 */
  maxHz: 1100,
} as const

export interface TrackedFrame {
  /** 분석 창 가운데의 샘플 번호(스트림 시작 기준). 이 프레임이 가리키는 시각이다. */
  centerFrame: number
  /** 음높이(MIDI, 소수). 음이 없으면 null. */
  midi: number | null
  clarity: number
  rms: number
}

/** 표본화 주파수에 맞는 창 길이. 48kHz 이하에서 2048, 그 위에서는 4096. */
export function defaultWindowSize(sampleRate: number): number {
  return sampleRate > 64000 ? 4096 : 2048
}

const HISTORY = 5
/** 음이 이만큼(프레임) 끊기면 다음 음은 새로 시작한 것으로 본다 */
const RESET_AFTER_SILENT_FRAMES = 5
/** 중앙값에서 이만큼(반음) 넘게 벗어나면 튄 값으로 의심한다 */
const JUMP_SEMITONES = 6
/** 옥타브를 옮겼을 때 중앙값과 이 안(반음)에 들어오면 옥타브 오류로 본다 */
const OCTAVE_MATCH_SEMITONES = 1.5

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * 옥타브 튐을 줄이는 중앙값 필터.
 * 최근 5프레임의 중앙값과 크게 다른 값이 들어오면, 옥타브 차이일 때는 옥타브만 옮겨 주고
 * 그렇지 않으면 중앙값으로 바꾼다. 실제로 음이 바뀐 것이면 3프레임(약 60ms) 뒤에 따라간다.
 * 평소 값은 그대로 통과시키므로 비브라토 같은 미세한 움직임은 뭉개지지 않는다.
 */
export class JumpFilter {
  private history: number[] = []
  private silentFrames = 0

  reset(): void {
    this.history = []
    this.silentFrames = 0
  }

  next(midi: number | null): number | null {
    if (midi === null) {
      this.silentFrames += 1
      if (this.silentFrames >= RESET_AFTER_SILENT_FRAMES) this.history = []
      return null
    }
    this.silentFrames = 0
    this.history.push(midi)
    if (this.history.length > HISTORY) this.history.shift()
    if (this.history.length < 3) return midi
    const reference = median(this.history)
    if (Math.abs(midi - reference) <= JUMP_SEMITONES) return midi
    const shifted = midi - 12 * Math.round((midi - reference) / 12)
    return Math.abs(shifted - reference) <= OCTAVE_MATCH_SEMITONES ? shifted : reference
  }
}

export class PitchTracker {
  readonly sampleRate: number
  readonly windowSize: number
  /** 프레임 간격(샘플) */
  readonly hop: number
  private readonly detector: PitchDetector<Float32Array>
  private readonly window: Float32Array
  private readonly filter = new JumpFilter()
  private readonly minClarity: number
  private readonly minRms: number
  private readonly minHz: number
  private readonly maxHz: number
  /** 창에 채워진 샘플 수 */
  private filled = 0
  /** 마지막 프레임 뒤로 들어온 샘플 수 */
  private sinceFrame = 0
  /** 다음에 들어올 샘플의 번호 */
  private nextFrame: number | null = null

  constructor(sampleRate: number, options: PitchOptions = {}) {
    this.sampleRate = sampleRate
    this.windowSize = options.windowSize ?? defaultWindowSize(sampleRate)
    this.hop = Math.max(1, Math.round(sampleRate / (options.framesPerSecond ?? PITCH_DEFAULTS.framesPerSecond)))
    this.minClarity = options.minClarity ?? PITCH_DEFAULTS.minClarity
    this.minRms = options.minRms ?? PITCH_DEFAULTS.minRms
    this.minHz = options.minHz ?? PITCH_DEFAULTS.minHz
    this.maxHz = options.maxHz ?? PITCH_DEFAULTS.maxHz
    this.detector = PitchDetector.forFloat32Array(this.windowSize)
    this.window = new Float32Array(this.windowSize)
  }

  reset(): void {
    this.filled = 0
    this.sinceFrame = 0
    this.nextFrame = null
    this.filter.reset()
  }

  /**
   * 샘플 블록을 이어 넣는다. startFrame은 블록 첫 샘플의 번호다.
   * 번호가 앞 블록과 이어지지 않으면(끊김) 창을 비우고 다시 채운다.
   */
  push(block: Float32Array, startFrame: number): TrackedFrame[] {
    if (this.nextFrame !== null && startFrame !== this.nextFrame) this.reset()
    const frames: TrackedFrame[] = []
    let offset = 0
    while (offset < block.length) {
      const count = Math.min(block.length - offset, this.hop - this.sinceFrame)
      this.append(block.subarray(offset, offset + count))
      offset += count
      this.sinceFrame += count
      if (this.sinceFrame >= this.hop) {
        this.sinceFrame = 0
        if (this.filled >= this.windowSize) {
          frames.push(this.analyze(startFrame + offset - this.windowSize / 2))
        }
      }
    }
    this.nextFrame = startFrame + block.length
    return frames
  }

  private append(samples: Float32Array): void {
    const size = this.windowSize
    if (samples.length >= size) {
      this.window.set(samples.subarray(samples.length - size))
      this.filled = size
      return
    }
    const overflow = this.filled + samples.length - size
    if (overflow > 0) {
      this.window.copyWithin(0, overflow, this.filled)
      this.filled -= overflow
    }
    this.window.set(samples, this.filled)
    this.filled += samples.length
  }

  private analyze(centerFrame: number): TrackedFrame {
    let sum = 0
    for (const sample of this.window) sum += sample * sample
    const rms = Math.min(1, Math.sqrt(sum / this.windowSize))
    if (rms < this.minRms) return { centerFrame, midi: this.filter.next(null), clarity: 0, rms }
    const [hz, clarity] = this.detector.findPitch(this.window, this.sampleRate)
    const voiced = clarity >= this.minClarity && hz >= this.minHz && hz <= this.maxHz
    return {
      centerFrame,
      midi: this.filter.next(voiced ? hzToMidi(hz) : null),
      clarity: Math.max(0, Math.min(clarity, 1)),
      rms,
    }
  }
}

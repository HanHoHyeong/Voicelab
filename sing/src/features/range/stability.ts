import { centsOff } from '../../core/music'

/**
 * 프레임 스트림에서 "기준음을 안정적으로 냈는지" 판정하는 순수 로직.
 * PitchFrame.time은 곡 시간이라 음역 테스트에서는 뜻이 없으므로, 프레임이 도착한 시각(at, ms)으로 잰다.
 */

export interface PitchSample {
  /** 프레임 도착 시각(ms) */
  at: number
  midi: number | null
  clarity: number
  rms: number
}

export interface HoldOptions {
  /** 기준음에서 허용하는 오차(cent, 경계 포함) */
  toleranceCents: number
  /** 이만큼 이어서 유지하면 성공(ms) */
  holdMs: number
  /** 이보다 신뢰도가 낮은 프레임은 낸 소리로 보지 않는다 */
  minClarity: number
  /** 이보다 작은 소리는 낸 소리로 보지 않는다 */
  minRms: number
  /** 잠깐 벗어나거나 끊겨도 이어진 것으로 봐 주는 시간(ms) */
  graceMs: number
  /** 프레임 간격이 이보다 벌어지면(탭이 멈췄다 돌아온 경우 등) 처음부터 다시 잰다(ms) */
  maxFrameGapMs: number
}

export const DEFAULT_HOLD: HoldOptions = {
  toleranceCents: 50,
  holdMs: 800,
  minClarity: 0.8,
  minRms: 0.01,
  graceMs: 120,
  maxFrameGapMs: 400,
}

export interface HoldState {
  /** 지금 이어지고 있는 유지 구간의 시작 시각. 없으면 null. */
  runStartAt: number | null
  /** 마지막으로 기준음 안에 있던 프레임의 시각 */
  lastOnAt: number | null
  /** 마지막으로 받은 프레임의 시각 */
  lastAt: number | null
  /** 성공 여부. 한번 true가 되면 그대로 유지된다. */
  held: boolean
}

export const EMPTY_HOLD: HoldState = { runStartAt: null, lastOnAt: null, lastAt: null, held: false }

/** 낸 소리로 볼 수 있는 프레임인지(음이 잡혔고 충분히 또렷하고 큰지) */
export function isVoiced(sample: PitchSample, options: HoldOptions = DEFAULT_HOLD): boolean {
  return sample.midi !== null && sample.clarity >= options.minClarity && sample.rms >= options.minRms
}

/** 이 프레임이 기준음 허용 오차 안에 있는지. 옥타브가 다르면 맞지 않은 것으로 본다. */
export function isOnTarget(sample: PitchSample, targetMidi: number, options: HoldOptions = DEFAULT_HOLD): boolean {
  if (!isVoiced(sample, options)) return false
  return Math.abs(centsOff(sample.midi!, targetMidi)) <= options.toleranceCents
}

/** 프레임 하나를 반영한 다음 상태를 돌려준다. */
export function advanceHold(
  state: HoldState,
  sample: PitchSample,
  targetMidi: number,
  options: HoldOptions = DEFAULT_HOLD,
): HoldState {
  if (state.held) return state
  let { runStartAt, lastOnAt } = state
  if (state.lastAt !== null && sample.at - state.lastAt > options.maxFrameGapMs) {
    runStartAt = null
    lastOnAt = null
  }
  if (isOnTarget(sample, targetMidi, options)) {
    runStartAt ??= sample.at
    lastOnAt = sample.at
    return { runStartAt, lastOnAt, lastAt: sample.at, held: sample.at - runStartAt >= options.holdMs }
  }
  if (lastOnAt !== null && sample.at - lastOnAt > options.graceMs) {
    runStartAt = null
    lastOnAt = null
  }
  return { runStartAt, lastOnAt, lastAt: sample.at, held: false }
}

/** 유지 진행률 0~1(화면 표시용) */
export function holdProgress(state: HoldState, options: HoldOptions = DEFAULT_HOLD): number {
  if (state.held) return 1
  if (state.runStartAt === null || state.lastOnAt === null) return 0
  return Math.min(1, (state.lastOnAt - state.runStartAt) / options.holdMs)
}

/** 프레임 목록에서 기준음을 안정적으로 유지한 첫 시각을 찾는다. 없으면 null. */
export function findStableHold(
  samples: PitchSample[],
  targetMidi: number,
  options: HoldOptions = DEFAULT_HOLD,
): number | null {
  let state = EMPTY_HOLD
  for (const sample of samples) {
    state = advanceHold(state, sample, targetMidi, options)
    if (state.held) return sample.at
  }
  return null
}

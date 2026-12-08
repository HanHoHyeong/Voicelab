import { advanceHold, DEFAULT_HOLD, EMPTY_HOLD, isVoiced } from './stability'
import type { HoldOptions, HoldState, PitchSample } from './stability'

/**
 * 한 방향(저음 또는 고음) 측정의 진행 상태를 다루는 순수 로직.
 * 기준음을 들려주고(listening) 따라 부르기를 기다리는(singing) 것을 반음씩 옮겨 가며 되풀이한다.
 * 시각은 전부 프레임 도착 시각(ms)이고, 소리를 내는 일은 화면이 cue 값의 변화를 보고 한다.
 */

/** 어떤 목소리로 따라 부르라고 안내하는 단계인지. 사용자가 고르는 것이고 자동으로 구분하지 않는다. */
export type Voice = 'chest' | 'falsetto'

export interface MeasureConfig {
  /** 1 = 반음씩 올라감(고음), -1 = 반음씩 내려감(저음) */
  direction: 1 | -1
  /** 첫 기준음 */
  startMidi: number
  /** 앞 단계에서 이미 낼 수 있다고 확인된 음. 첫 음부터 실패해도 이 음을 한계로 기록한다. */
  knownGoodMidi?: number
  /** 기준음을 옮길 수 있는 범위 */
  minMidi: number
  maxMidi: number
  /** 기준음 길이(ms) */
  toneMs: number
  /** 기준음이 끝난 뒤 판정을 시작하기까지 두는 틈(ms). 스피커 소리가 마이크로 들어가 저절로 성공하는 것을 막는다. */
  guardMs: number
  /** 기준음이 끝난 뒤 성공을 기다리는 시간(ms) */
  attemptMs: number
  /** 한 음에서 허용하는 시도 횟수. 다 쓰면 마지막 성공 음을 한계로 기록한다. */
  maxAttempts: number
  hold: HoldOptions
}

export const MEASURE_DEFAULTS = {
  minMidi: 36,
  maxMidi: 88,
  toneMs: 900,
  guardMs: 150,
  attemptMs: 4000,
  maxAttempts: 2,
  hold: DEFAULT_HOLD,
} satisfies Partial<MeasureConfig>

export type MeasurePhase = 'listening' | 'singing' | 'done'
export type MeasureEndReason = 'failed' | 'stopped' | 'bound'

export interface MeasureState {
  phase: MeasurePhase
  /** 지금 들려주는(또는 따라 부를) 기준음 */
  targetMidi: number
  /** 이 음에서 몇 번째 시도인지(1부터) */
  attempt: number
  /** 지금 단계가 시작된 시각 */
  phaseStartedAt: number
  hold: HoldState
  /** 마지막으로 성공한 음 */
  lastSuccessMidi: number | null
  /** 측정이 끝났을 때의 한계 음. 한 번도 성공하지 못했으면 null. */
  limitMidi: number | null
  endReason: MeasureEndReason | null
  /** 기준음을 새로 들려줘야 할 때마다 1씩 커진다 */
  cue: number
  /** 가장 최근 프레임에서 들린 음(화면 표시용). 소리가 없으면 null. */
  heardMidi: number | null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function startMeasure(config: MeasureConfig, at: number): MeasureState {
  return {
    phase: 'listening',
    targetMidi: clamp(config.startMidi, config.minMidi, config.maxMidi),
    attempt: 1,
    phaseStartedAt: at,
    hold: EMPTY_HOLD,
    lastSuccessMidi: config.knownGoodMidi ?? null,
    limitMidi: null,
    endReason: null,
    cue: 1,
    heardMidi: null,
  }
}

function finish(state: MeasureState, reason: MeasureEndReason, limitMidi: number | null): MeasureState {
  return { ...state, phase: 'done', endReason: reason, limitMidi, hold: EMPTY_HOLD }
}

function listenTo(state: MeasureState, targetMidi: number, attempt: number, at: number): MeasureState {
  return { ...state, phase: 'listening', targetMidi, attempt, phaseStartedAt: at, hold: EMPTY_HOLD, cue: state.cue + 1 }
}

function succeed(state: MeasureState, config: MeasureConfig, at: number): MeasureState {
  const done = { ...state, lastSuccessMidi: state.targetMidi }
  const next = state.targetMidi + config.direction
  if (next < config.minMidi || next > config.maxMidi) return finish(done, 'bound', state.targetMidi)
  return listenTo(done, next, 1, at)
}

function fail(state: MeasureState, config: MeasureConfig, at: number): MeasureState {
  if (state.attempt < config.maxAttempts) return listenTo(state, state.targetMidi, state.attempt + 1, at)
  return finish(state, 'failed', state.lastSuccessMidi)
}

/** 시간이 흘러서 생기는 전환(기준음 끝 → 따라 부르기, 시간 초과 → 실패)을 반영한다. */
function settle(state: MeasureState, config: MeasureConfig, at: number): MeasureState {
  if (state.phase === 'listening') {
    const singFrom = state.phaseStartedAt + config.toneMs + config.guardMs
    if (at < singFrom) return state
    state = { ...state, phase: 'singing', phaseStartedAt: singFrom, hold: EMPTY_HOLD }
  }
  if (state.phase === 'singing' && at - state.phaseStartedAt >= config.attemptMs) {
    // 막 유지하고 있는 중이면 끊지 않고 그 결과를 기다린다.
    const { runStartAt, lastOnAt } = state.hold
    const holding = runStartAt !== null && lastOnAt !== null && at - lastOnAt <= config.hold.graceMs
    if (!holding) return fail(state, config, at)
  }
  return state
}

/** 마이크 프레임 하나를 반영한다. */
export function measureFrame(state: MeasureState, config: MeasureConfig, sample: PitchSample): MeasureState {
  if (state.phase === 'done') return state
  const heardMidi = isVoiced(sample, config.hold) ? sample.midi : null
  const settled = settle(state, config, sample.at)
  if (settled.phase !== 'singing') return { ...settled, heardMidi }
  const hold = advanceHold(settled.hold, sample, settled.targetMidi, config.hold)
  if (hold.held) return { ...succeed(settled, config, sample.at), heardMidi }
  return { ...settled, hold, heardMidi }
}

/** 프레임이 오지 않아도 시간이 흐른 것을 반영한다(주기적으로 부른다). */
export function measureTick(state: MeasureState, config: MeasureConfig, at: number): MeasureState {
  if (state.phase === 'done') return state
  return settle(state, config, at)
}

/** "여기까지가 편해요": 마지막으로 성공한 음을 한계로 기록하고 끝낸다. */
export function stopMeasure(state: MeasureState): MeasureState {
  if (state.phase === 'done') return state
  return finish(state, 'stopped', state.lastSuccessMidi)
}

/** "다시 듣기": 시도 횟수는 그대로 두고 같은 기준음을 다시 들려준다. */
export function replayCue(state: MeasureState, at: number): MeasureState {
  if (state.phase === 'done') return state
  return listenTo(state, state.targetMidi, state.attempt, at)
}

import { describe, expect, it } from 'vitest'
import { MEASURE_DEFAULTS, measureFrame, measureTick, replayCue, startMeasure, stopMeasure } from './measure'
import type { MeasureConfig, MeasureState, Voice } from './measure'
import { mockSingerFrame } from './mockRangePitchSource'
import type { MockSingerLimits } from './mockRangePitchSource'
import type { ReferenceCue } from './referenceTone'
import type { PitchSample } from './stability'

const STEP_MS = 20
/** 기준음이 끝나고 판정이 시작되는 시각(기준음 시작 기준) */
const SING_FROM = MEASURE_DEFAULTS.toneMs + MEASURE_DEFAULTS.guardMs

function config(overrides: Partial<MeasureConfig> & Pick<MeasureConfig, 'direction' | 'startMidi'>): MeasureConfig {
  return { ...MEASURE_DEFAULTS, ...overrides }
}

function voiced(at: number, midi: number): PitchSample {
  return { at, midi, clarity: 0.95, rms: 0.3 }
}

/** from~to 동안 sing(at)이 돌려주는 음을 20ms 간격으로 넣는다 */
function feed(
  state: MeasureState,
  cfg: MeasureConfig,
  from: number,
  to: number,
  sing: (at: number, state: MeasureState) => number | null,
): MeasureState {
  for (let at = from; at <= to && state.phase !== 'done'; at += STEP_MS) {
    const midi = sing(at, state)
    state = measureFrame(state, cfg, midi === null ? { at, midi: null, clarity: 0, rms: 0 } : voiced(at, midi))
  }
  return state
}

/** 가짜 목소리가 기준음을 듣고 따라 부르게 해서 측정을 끝까지 돌린다 */
function runWithMockSinger(cfg: MeasureConfig, voice: Voice, limits: MockSingerLimits): MeasureState {
  let state = startMeasure(cfg, 0)
  let cue: ReferenceCue | null = null
  let cueAt = 0
  let seenCue = 0
  for (let at = 0; at < 600_000 && state.phase !== 'done'; at += STEP_MS) {
    if (state.cue !== seenCue) {
      seenCue = state.cue
      cue = { midi: state.targetMidi, voice, durationMs: cfg.toneMs }
      cueAt = at
    }
    state = measureFrame(state, cfg, { at, ...mockSingerFrame(cue, at - cueAt, limits) })
  }
  return state
}

const LIMITS: MockSingerLimits = { lowMidi: 45, highMidi: 64, falsettoHighMidi: 71 }

describe('측정 진행', () => {
  it('기준음이 울리는 동안 들어온 소리는 판정하지 않는다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    let state = startMeasure(cfg, 0)
    state = feed(state, cfg, 0, SING_FROM - STEP_MS, () => 60)
    expect(state).toMatchObject({ phase: 'listening', targetMidi: 60, lastSuccessMidi: null })
    // 판정은 기준음이 끝난 뒤부터 800ms를 다시 채워야 한다.
    state = feed(state, cfg, SING_FROM, SING_FROM + 780, () => 60)
    expect(state).toMatchObject({ phase: 'singing', targetMidi: 60 })
    state = feed(state, cfg, SING_FROM + 800, SING_FROM + 800, () => 60)
    expect(state).toMatchObject({ phase: 'listening', targetMidi: 61, attempt: 1, lastSuccessMidi: 60, cue: 2 })
  })

  it('성공하면 방향대로 반음씩 옮겨 간다', () => {
    const cfg = config({ direction: -1, startMidi: 50 })
    let state = startMeasure(cfg, 0)
    state = feed(state, cfg, 0, 7000, (_at, current) => current.targetMidi)
    expect(state.lastSuccessMidi).toBe(48)
    expect(state.targetMidi).toBe(47)
  })

  it('같은 음에서 두 번 실패하면 마지막 성공 음을 한계로 기록한다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    let state = startMeasure(cfg, 0)
    // 60, 61은 따라 부르고 62부터는 61에 머문다.
    state = feed(state, cfg, 0, 60_000, (_at, current) => Math.min(current.targetMidi, 61))
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: 61, targetMidi: 62, attempt: 2 })
  })

  it('한 번 실패한 뒤 다시 성공하면 계속 진행한다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    let state = startMeasure(cfg, 0)
    state = feed(state, cfg, 0, SING_FROM + cfg.attemptMs + STEP_MS, () => null)
    expect(state).toMatchObject({ phase: 'listening', targetMidi: 60, attempt: 2, cue: 2 })
    const retryAt = state.phaseStartedAt
    state = feed(state, cfg, retryAt, retryAt + SING_FROM + 900, () => 60)
    expect(state).toMatchObject({ targetMidi: 61, attempt: 1, lastSuccessMidi: 60 })
  })

  it('프레임이 전혀 오지 않아도 시간이 지나면 실패로 끝난다', () => {
    const cfg = config({ direction: -1, startMidi: 50 })
    let state = startMeasure(cfg, 0)
    for (let at = 0; at <= 12_000; at += 100) state = measureTick(state, cfg, at)
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: null })
  })

  it('첫 음부터 실패해도 앞 단계에서 확인된 음이 있으면 그 음을 한계로 기록한다', () => {
    const cfg = config({ direction: 1, startMidi: 61, knownGoodMidi: 60 })
    let state = startMeasure(cfg, 0)
    state = feed(state, cfg, 0, 12_000, () => null)
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: 60 })
  })

  it('유지하는 중에는 시간이 다 돼도 끊지 않는다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    let state = startMeasure(cfg, 0)
    const startSinging = SING_FROM + cfg.attemptMs - 400
    state = feed(state, cfg, 0, startSinging - STEP_MS, () => null)
    state = feed(state, cfg, startSinging, startSinging + 900, () => 60)
    expect(state).toMatchObject({ targetMidi: 61, attempt: 1, lastSuccessMidi: 60 })
  })

  it('"여기까지가 편해요"는 마지막 성공 음을 한계로 기록한다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    let state = startMeasure(cfg, 0)
    expect(stopMeasure(state)).toMatchObject({ phase: 'done', endReason: 'stopped', limitMidi: null })
    state = feed(state, cfg, 0, 5000, (_at, current) => current.targetMidi)
    const stopped = stopMeasure(state)
    expect(stopped).toMatchObject({ phase: 'done', endReason: 'stopped', limitMidi: state.lastSuccessMidi })
    expect(stopped.limitMidi).toBe(61)
    expect(stopMeasure(stopped)).toBe(stopped)
  })

  it('옮길 수 있는 범위 끝에 닿으면 그 음에서 끝낸다', () => {
    const cfg = config({ direction: 1, startMidi: 60, maxMidi: 61 })
    let state = startMeasure(cfg, 0)
    state = feed(state, cfg, 0, 10_000, (_at, current) => current.targetMidi)
    expect(state).toMatchObject({ phase: 'done', endReason: 'bound', limitMidi: 61 })
  })

  it('"다시 듣기"는 시도 횟수를 그대로 두고 기준음만 다시 들려준다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    const state = feed(startMeasure(cfg, 0), cfg, 0, 2000, () => null)
    const replayed = replayCue(state, 2000)
    expect(replayed).toMatchObject({ phase: 'listening', targetMidi: 60, attempt: 1, cue: 2, phaseStartedAt: 2000 })
  })

  it('들리는 음을 화면 표시용으로 남긴다', () => {
    const cfg = config({ direction: 1, startMidi: 60 })
    let state = measureFrame(startMeasure(cfg, 0), cfg, voiced(20, 57.3))
    expect(state.heardMidi).toBe(57.3)
    state = measureFrame(state, cfg, { at: 40, midi: 57.3, clarity: 0.2, rms: 0.3 })
    expect(state.heardMidi).toBeNull()
  })
})

describe('가짜 목소리로 끝까지 측정', () => {
  it('저음: 낼 수 있는 최저음에서 멈춘다', () => {
    const state = runWithMockSinger(config({ direction: -1, startMidi: 48 }), 'chest', LIMITS)
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: 45 })
  })

  it('고음: 진성 최고음에서 멈춘다', () => {
    const state = runWithMockSinger(config({ direction: 1, startMidi: 49, knownGoodMidi: 48 }), 'chest', LIMITS)
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: 64 })
  })

  it('가성: 가성 최고음에서 멈춘다', () => {
    const state = runWithMockSinger(config({ direction: 1, startMidi: 62 }), 'falsetto', LIMITS)
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: 71 })
  })

  it('시작음부터 못 내면 한계가 없다', () => {
    const state = runWithMockSinger(config({ direction: -1, startMidi: 40 }), 'chest', LIMITS)
    expect(state).toMatchObject({ phase: 'done', endReason: 'failed', limitMidi: null })
  })
})

describe('mockSingerFrame', () => {
  const cue: ReferenceCue = { midi: 60, voice: 'chest', durationMs: 900 }

  it('기준음이 끝나기 전과 한참 뒤에는 소리를 내지 않는다', () => {
    expect(mockSingerFrame(null, 0, LIMITS).midi).toBeNull()
    expect(mockSingerFrame(cue, 500, LIMITS).midi).toBeNull()
    expect(mockSingerFrame(cue, 1100, LIMITS).midi).toBeNull()
    expect(mockSingerFrame(cue, 5000, LIMITS).midi).toBeNull()
  })

  it('낼 수 있는 음은 기준음 가까이에서 또렷하게 낸다', () => {
    const frame = mockSingerFrame(cue, 1600, LIMITS)
    expect(Math.abs(frame.midi! - 60)).toBeLessThan(0.1)
    expect(frame.clarity).toBeGreaterThan(0.9)
  })

  it('한계 밖의 음은 기준음에 닿지 못한다', () => {
    for (let since = 1150; since <= 2950; since += 20) {
      const tooHigh = mockSingerFrame({ ...cue, midi: 65 }, since, LIMITS)
      expect(tooHigh.midi!).toBeLessThan(64.5)
      const tooLow = mockSingerFrame({ ...cue, midi: 44 }, since, LIMITS)
      expect(tooLow.clarity).toBeLessThan(0.8)
    }
  })

  it('가성 단계에서는 가성 최고음까지 낸다', () => {
    expect(Math.abs(mockSingerFrame({ midi: 70, voice: 'falsetto', durationMs: 900 }, 1600, LIMITS).midi! - 70)).toBeLessThan(0.1)
    expect(mockSingerFrame({ midi: 70, voice: 'chest', durationMs: 900 }, 1600, LIMITS).midi!).toBeLessThan(64.5)
  })
})

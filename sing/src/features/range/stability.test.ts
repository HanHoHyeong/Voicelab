import { describe, expect, it } from 'vitest'
import { advanceHold, DEFAULT_HOLD, EMPTY_HOLD, findStableHold, holdProgress, isOnTarget } from './stability'
import type { PitchSample } from './stability'

const STEP_MS = 20

/** from~to(ms) 동안 20ms 간격으로 같은 소리를 내는 프레임 */
function frames(from: number, to: number, midi: number | null, extra: Partial<PitchSample> = {}): PitchSample[] {
  const list: PitchSample[] = []
  for (let at = from; at <= to; at += STEP_MS) {
    list.push({ at, midi, clarity: midi === null ? 0 : 0.95, rms: midi === null ? 0 : 0.3, ...extra })
  }
  return list
}

describe('isOnTarget', () => {
  it('±50 cent 경계까지는 맞은 것으로 본다', () => {
    const sample = (midi: number): PitchSample => ({ at: 0, midi, clarity: 0.95, rms: 0.3 })
    expect(isOnTarget(sample(60.5), 60)).toBe(true)
    expect(isOnTarget(sample(59.5), 60)).toBe(true)
    expect(isOnTarget(sample(60.51), 60)).toBe(false)
    expect(isOnTarget(sample(59.49), 60)).toBe(false)
  })

  it('옥타브가 다르면 맞지 않은 것으로 본다', () => {
    expect(isOnTarget({ at: 0, midi: 48, clarity: 0.95, rms: 0.3 }, 60)).toBe(false)
    expect(isOnTarget({ at: 0, midi: 72, clarity: 0.95, rms: 0.3 }, 60)).toBe(false)
  })

  it('무음이거나 또렷하지 않거나 너무 작은 소리는 낸 소리가 아니다', () => {
    expect(isOnTarget({ at: 0, midi: null, clarity: 0, rms: 0 }, 60)).toBe(false)
    expect(isOnTarget({ at: 0, midi: 60, clarity: DEFAULT_HOLD.minClarity - 0.01, rms: 0.3 }, 60)).toBe(false)
    expect(isOnTarget({ at: 0, midi: 60, clarity: 0.95, rms: DEFAULT_HOLD.minRms / 2 }, 60)).toBe(false)
    expect(isOnTarget({ at: 0, midi: 60, clarity: DEFAULT_HOLD.minClarity, rms: DEFAULT_HOLD.minRms }, 60)).toBe(true)
  })
})

describe('findStableHold', () => {
  it('허용 오차 안에서 800ms를 유지한 시점에 성공한다', () => {
    expect(findStableHold(frames(0, 2000, 60.2), 60)).toBe(800)
    expect(findStableHold(frames(500, 2000, 59.7), 60)).toBe(1300)
  })

  it('유지 시간이 모자라면 성공하지 않는다', () => {
    expect(findStableHold(frames(0, 780, 60), 60)).toBeNull()
    expect(findStableHold([...frames(0, 780, 60), ...frames(800, 2000, null)], 60)).toBeNull()
  })

  it('다른 음을 내면 아무리 오래 내도 성공하지 않는다', () => {
    expect(findStableHold(frames(0, 3000, 61), 60)).toBeNull()
    expect(findStableHold(frames(0, 3000, 48), 60)).toBeNull()
  })

  it('흔들려서 자꾸 벗어나면 성공하지 않는다', () => {
    const wobbly: PitchSample[] = []
    for (let start = 0; start < 4000; start += 500) {
      wobbly.push(...frames(start, start + 280, 60), ...frames(start + 300, start + 480, 61.2))
    }
    expect(findStableHold(wobbly, 60)).toBeNull()
  })

  it('잠깐(120ms 이내) 끊기거나 벗어난 것은 이어진 것으로 본다', () => {
    const samples = [...frames(0, 400, 60), ...frames(420, 500, null), ...frames(520, 1000, 60)]
    expect(findStableHold(samples, 60)).toBe(800)
  })

  it('120ms 넘게 벗어나면 처음부터 다시 잰다', () => {
    const samples = [...frames(0, 400, 60), ...frames(420, 600, 62), ...frames(620, 2000, 60)]
    expect(findStableHold(samples, 60)).toBe(1420)
  })

  it('음을 끌어올리며 시작해도 기준음에 들어온 뒤부터 잰다', () => {
    const samples = [...frames(0, 80, 59.2), ...frames(100, 2000, 60.05)]
    expect(findStableHold(samples, 60)).toBe(900)
  })

  it('프레임이 오래 멈췄다 돌아오면 그 사이를 유지한 것으로 치지 않는다', () => {
    const samples = [...frames(0, 300, 60), ...frames(1000, 2000, 60)]
    expect(findStableHold(samples, 60)).toBe(1800)
  })

  it('신뢰도가 낮은 프레임만 있으면 성공하지 않는다', () => {
    expect(findStableHold(frames(0, 3000, 60, { clarity: 0.5 }), 60)).toBeNull()
  })

  it('유지 시간을 바꿀 수 있다', () => {
    expect(findStableHold(frames(0, 2000, 60), 60, { ...DEFAULT_HOLD, holdMs: 300 })).toBe(300)
  })
})

describe('advanceHold', () => {
  it('진행률이 0에서 1까지 오르고, 성공한 뒤에는 바뀌지 않는다', () => {
    let state = EMPTY_HOLD
    expect(holdProgress(state)).toBe(0)
    for (const sample of frames(0, 400, 60)) state = advanceHold(state, sample, 60)
    expect(holdProgress(state)).toBeCloseTo(0.5)
    expect(state.held).toBe(false)
    for (const sample of frames(420, 800, 60)) state = advanceHold(state, sample, 60)
    expect(state.held).toBe(true)
    expect(holdProgress(state)).toBe(1)
    const after = advanceHold(state, { at: 900, midi: 70, clarity: 0.95, rms: 0.3 }, 60)
    expect(after).toBe(state)
  })

  it('벗어나면 진행률이 0으로 돌아간다', () => {
    let state = EMPTY_HOLD
    for (const sample of frames(0, 400, 60)) state = advanceHold(state, sample, 60)
    for (const sample of frames(420, 700, null)) state = advanceHold(state, sample, 60)
    expect(holdProgress(state)).toBe(0)
  })
})

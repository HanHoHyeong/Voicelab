import { describe, expect, it } from 'vitest'
import type { LoopRange } from '../core/contracts'
import { Timeline, type PlanWindow } from './timeline'

const BEAT = 0.75
/** 회차 시작 = 구간 시작에서 카운트인 박 수만큼 앞(고른 박) */
const ENTRY = (loop: LoopRange) => loop.start - Math.max(0, loop.countInBeats ?? 0) * BEAT

/** step 간격으로 until까지 예약을 밀면서 창을 모은다 */
function planTo(timeline: Timeline, from: number, until: number, step = 0.1): PlanWindow[] {
  const windows: PlanWindow[] = []
  for (let t = from; t <= until + 1e-9; t += step) windows.push(...timeline.plan(t))
  return windows
}

describe('Timeline', () => {
  it('plans contiguous windows and maps audio time to song time', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.begin(10, 5, 0)
    const windows = planTo(timeline, 10, 12)
    expect(windows[0]).toMatchObject({ ctxFrom: 10, songFrom: 5, entry: true, boundary: false })
    for (let i = 1; i < windows.length; i++) {
      expect(windows[i].songFrom).toBe(windows[i - 1].songTo)
      expect(windows[i].entry).toBe(false)
    }
    expect(windows.at(-1)!.songTo).toBeCloseTo(7)
    expect(timeline.horizon).toBeCloseTo(12)
    expect(timeline.positionAt(11)).toBeCloseTo(6)
  })

  it('holds the start position until the start time is reached', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.begin(10, 5, 0)
    expect(timeline.positionAt(9.5)).toBe(5)
    expect(timeline.positionAt(10)).toBe(5)
  })

  it('applies a rate change at the horizon without a jump', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.begin(0, 0, 0)
    timeline.plan(2)
    timeline.setRate(0.5)
    const [window] = timeline.plan(4)
    expect(window).toMatchObject({ ctxFrom: 2, songFrom: 2, rate: 0.5, entry: false })
    expect(window.songTo).toBeCloseTo(3)
    // 바뀌기 전 구간은 원래 속도, 그 뒤는 새 속도
    expect(timeline.positionAt(1.5)).toBeCloseTo(1.5)
    expect(timeline.positionAt(2)).toBeCloseTo(2)
    expect(timeline.positionAt(3)).toBeCloseTo(2.5)
    expect(timeline.advanceHeard(3)).toEqual([])
  })

  it('wraps a loop through the count-in and reports each iteration when it is heard', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.setLoop({ start: 6, end: 12, countInBeats: 4, repeat: 2 })
    expect(timeline.loopEntry()).toBeCloseTo(3)
    timeline.begin(100, 3, 0)

    // 1회차: 카운트인 3초 + 구간 6초 = 109에 끝나고, 곧바로 2회차 카운트인이 이어진다
    const first = [...planTo(timeline, 100, 108.9), ...timeline.plan(109.05)]
    const closing = first.find((window) => window.boundary)!
    expect(closing.songTo).toBe(12)
    const reentry = first.at(-1)!
    expect(reentry).toMatchObject({ entry: true, songFrom: 3 })
    expect(reentry.ctxFrom).toBeCloseTo(109)

    expect(timeline.positionAt(108.9)).toBeCloseTo(11.9)
    expect(timeline.positionAt(109.01)).toBeCloseTo(3.01)
    // 듣는 위치가 경계를 지나기 전에는 알리지 않는다
    expect(timeline.advanceHeard(108.99)).toEqual([])
    expect(timeline.advanceHeard(109.01)).toEqual([{ kind: 'loop', iteration: 1, done: false }])
    expect(timeline.advanceHeard(109.02)).toEqual([])

    // 2회차가 끝나면 더 예약하지 않고 구간 끝에 머문다
    const second = planTo(timeline, 109.1, 125)
    expect(second.at(-1)).toMatchObject({ boundary: true, songTo: 12 })
    expect(timeline.plan(130)).toEqual([])
    expect(timeline.advanceHeard(118.01)).toEqual([{ kind: 'loop', iteration: 2, done: true }])
    expect(timeline.positionAt(125)).toBe(12)
  })

  it('loops without a count-in when countInBeats is 0', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.setLoop({ start: 6, end: 8 })
    timeline.begin(0, 6, 0)
    const windows = timeline.plan(5)
    expect(windows.filter((window) => window.boundary)).toHaveLength(2)
    expect(windows.filter((window) => window.entry).map((window) => window.songFrom)).toEqual([6, 6, 6])
    expect(timeline.positionAt(4.5)).toBeCloseTo(6.5)
    expect(timeline.advanceHeard(4.5).map((b) => b.kind === 'loop' && b.iteration)).toEqual([1, 2])
  })

  it('ends at the song end', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.begin(0, 58, 0)
    const windows = timeline.plan(10)
    expect(windows).toHaveLength(1)
    expect(windows[0]).toMatchObject({ songTo: 60, boundary: true, limit: 60 })
    expect(timeline.horizon).toBeCloseTo(2)
    expect(timeline.advanceHeard(1.9)).toEqual([])
    expect(timeline.advanceHeard(2.5)).toEqual([{ kind: 'end' }])
    expect(timeline.positionAt(9)).toBe(60)
  })

  it('keeps going when a loop is set around the planned position, and asks for a restart otherwise', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.begin(0, 6.5, 0)
    timeline.plan(0.5)
    // 예약 위치(7.0)가 새 구간 안이면 이어 간다
    expect(timeline.setLoop({ start: 6, end: 12 })).toBe(true)
    const windows = timeline.plan(6)
    expect(windows.some((window) => window.boundary && window.songTo === 12)).toBe(true)
    // 아직 들리지 않은 회차 경계가 남아 있으면 다시 시작해야 한다
    expect(timeline.setLoop(null)).toBe(false)
  })

  it('reports that a restart is needed when the planned position is past the new loop end', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.begin(0, 11.95, 0)
    timeline.plan(0.1)
    expect(timeline.setLoop({ start: 6, end: 12 })).toBe(false)
  })

  it('does not spin forever on a tiny loop', () => {
    const timeline = new Timeline(60, ENTRY)
    timeline.setLoop({ start: 1, end: 1.001 })
    timeline.begin(0, 1, 0)
    expect(timeline.plan(10).length).toBeLessThan(40)
  })
})

import { describe, expect, it } from 'vitest'
import { SmoothClock } from './clock'

/**
 * 가짜 오디오 장치: 벽시계가 흐르는 동안 currentTime은 quantum 단위로만 올라간다.
 * stalledUntil 전에는 장치가 아직 돌지 않아 0에 머문다.
 */
function setup({ quantum = 0.01, stalledUntil = 0 } = {}) {
  let wall = 100
  const trueAudio = () => Math.max(0, wall - 100 - stalledUntil)
  const audio = () => Math.floor(trueAudio() / quantum + 1e-9) * quantum
  const clock = new SmoothClock(audio, () => wall)
  const advance = (seconds: number) => {
    wall += seconds
    return clock.read()
  }
  return { clock, advance, audio, trueAudio }
}

describe('SmoothClock', () => {
  it('fills in between coarse currentTime updates', () => {
    const { clock, advance, audio, trueAudio } = setup()
    clock.read()
    let previous = -Infinity
    let worst = 0
    // 화면 갱신(16.7ms)과 스케줄러(25ms)가 섞여 읽는 상황
    for (let i = 0; i < 600; i++) {
      const value = advance(i % 3 === 0 ? 0.0087 : 0.0167)
      expect(value).toBeGreaterThanOrEqual(previous)
      expect(value).toBeGreaterThanOrEqual(audio() - 1e-9)
      if (i > 60) worst = Math.max(worst, Math.abs(value - trueAudio()))
      previous = value
    }
    // 그대로 쓰면 최대 10ms(갱신 간격)씩 어긋나지만, 메운 값은 그보다 훨씬 가깝다
    expect(worst).toBeLessThan(0.003)
  })

  it('does not run ahead while a new context is still starting up', () => {
    const { clock, advance, trueAudio } = setup({ stalledUntil: 0.6 })
    clock.read()
    for (let i = 0; i < 36; i++) {
      // 장치가 멈춰 있는 동안 벽시계를 따라 달아나지 않는다
      expect(advance(0.0167)).toBeLessThanOrEqual(0.05 + 1e-9)
    }
    let worst = 0
    for (let i = 0; i < 120; i++) {
      const value = advance(0.0167)
      if (i > 20) worst = Math.max(worst, value - trueAudio())
    }
    // 돌기 시작한 뒤에는 곧 실제 시각에 붙는다(갱신 간격의 절반 이내)
    expect(worst).toBeLessThan(0.006)
  })

  it('recovers after the audio stalls mid-stream', () => {
    let wall = 0
    let lost = 0
    const trueAudio = () => wall - lost
    const clock = new SmoothClock(
      () => Math.floor(trueAudio() / 0.01 + 1e-9) * 0.01,
      () => wall,
    )
    const step = () => {
      wall += 0.0167
      return clock.read()
    }
    for (let i = 0; i < 100; i++) step()
    // 오디오가 0.3초 끊긴다(벽시계는 흐르고 currentTime은 멈춘다)
    wall += 0.3
    lost += 0.3
    let worst = 0
    for (let i = 0; i < 100; i++) {
      const value = step()
      if (i > 20) worst = Math.max(worst, Math.abs(value - trueAudio()))
    }
    expect(worst).toBeLessThan(0.006)
  })
})

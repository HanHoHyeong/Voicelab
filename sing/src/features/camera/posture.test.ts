import { describe, expect, it } from 'vitest'
import type { PostureStatus } from '../../core/types'
import { INFERENCE_FPS, POSTURE_TIMING } from './config'
import { LM } from './landmarks'
import {
  assessLevels,
  buildBaseline,
  computeMetrics,
  createPostureTracker,
  measureDeviations,
  scoreFromLevels,
  statusChanged,
  type PostureBaseline,
  type PostureMetrics,
} from './posture'
import { synthesizePose, type SyntheticPoseParams } from './syntheticPose'

function metricsOf(params: Partial<SyntheticPoseParams> = {}, aspect = 4 / 3): PostureMetrics {
  const metrics = computeMetrics(synthesizePose(params, aspect))
  expect(metrics).not.toBeNull()
  return metrics!
}

function neutralBaseline(params: Partial<SyntheticPoseParams> = {}): PostureBaseline {
  const baseline = buildBaseline(Array.from({ length: 12 }, () => metricsOf(params)), 10)
  expect(baseline).not.toBeNull()
  return baseline!
}

/** 기준 자세 대비 문제별 수준 */
function levelsOf(params: Partial<SyntheticPoseParams>, base: Partial<SyntheticPoseParams> = {}) {
  const baseline = neutralBaseline(base)
  return assessLevels(measureDeviations(metricsOf({ ...base, ...params }), baseline), true).issues
}

describe('computeMetrics', () => {
  it('바른 자세에서 기울기 0, 정면, 상체 지표가 나온다', () => {
    const m = metricsOf()
    expect(m.neck).toBeGreaterThan(0.45)
    expect(m.neck).toBeLessThan(0.6)
    expect(m.tilt).toBeCloseTo(0, 5)
    expect(m.headYaw).toBeCloseTo(0, 5)
    expect(m.bodyTurn).toBeCloseTo(0, 5)
    expect(m.frontal).toBe(true)
    expect(m.torso).not.toBeNull()
    expect(m.torsoLean).toBeCloseTo(0, 5)
  })

  it('카메라와의 거리나 화면 비가 달라도 지표가 거의 같다', () => {
    const near = metricsOf({ distance: 1.2 })
    const far = metricsOf({ distance: 3 })
    const wide = metricsOf({}, 16 / 9)
    const base = metricsOf()
    for (const other of [near, far, wide]) {
      expect(other.neck / base.neck).toBeCloseTo(1, 1)
      expect(other.shoulderOpen / base.shoulderOpen).toBeCloseTo(1, 1)
      expect(other.torso! / base.torso!).toBeCloseTo(1, 1)
    }
  })

  it('world 랜드마크가 없으면 이미지 z로 깊이를 대신한다', () => {
    const upright = synthesizePose()
    const forward = synthesizePose({ headForward: 0.08 })
    const a = computeMetrics({ image: upright.image, aspect: upright.aspect })!
    const b = computeMetrics({ image: forward.image, aspect: forward.aspect })!
    expect(b.headDepth).toBeGreaterThan(a.headDepth + 0.1)
  })

  it('귀나 어깨가 안 보이거나 랜드마크가 모자라면 null', () => {
    const pose = synthesizePose()
    const hiddenEar = pose.image.map((p, i) => (i === LM.leftEar ? { ...p, visibility: 0.2 } : p))
    expect(computeMetrics({ ...pose, image: hiddenEar })).toBeNull()
    expect(computeMetrics({ ...pose, image: pose.image.slice(0, 20) })).toBeNull()
  })

  it('엉덩이가 안 보이면 상체 지표만 비운다', () => {
    const m = metricsOf({ hipsVisible: false })
    expect(m.torso).toBeNull()
    expect(m.torsoLean).toBeNull()
    expect(m.neck).toBeGreaterThan(0.45)
  })

  it('몸이나 고개를 많이 돌리면 정면이 아니라고 본다', () => {
    expect(metricsOf({ turnDeg: 10 }).frontal).toBe(true)
    expect(metricsOf({ turnDeg: 40 }).frontal).toBe(false)
  })
})

describe('buildBaseline', () => {
  it('정면 프레임이 모자라면 null', () => {
    const few = Array.from({ length: 5 }, () => metricsOf())
    expect(buildBaseline(few, 10)).toBeNull()
    const turned = Array.from({ length: 20 }, () => metricsOf({ turnDeg: 40 }))
    expect(buildBaseline(turned, 10)).toBeNull()
  })

  it('중앙값을 써서 튀는 프레임에 흔들리지 않는다', () => {
    const samples = Array.from({ length: 11 }, () => metricsOf())
    samples.push(metricsOf({ shoulderLift: 0.08 }))
    const baseline = buildBaseline(samples, 10)!
    expect(baseline.neck).toBeCloseTo(metricsOf().neck, 5)
    expect(baseline.calibrated).toBe(true)
  })

  it('엉덩이가 안 보인 채 잡은 기준은 상체 항목이 null', () => {
    const baseline = neutralBaseline({ hipsVisible: false })
    expect(baseline.torso).toBeNull()
    expect(baseline.torsoLean).toBeNull()
  })
})

describe('assessLevels (기준 자세 대비)', () => {
  it('바른 자세는 모든 문제가 0에 가깝다', () => {
    const issues = levelsOf({})
    for (const level of Object.values(issues)) expect(level).toBeLessThan(0.1)
    expect(scoreFromLevels(issues)).toBe(100)
  })

  it('어깨를 들면 어깨 들림만 올라간다', () => {
    const issues = levelsOf({ shoulderLift: 0.04 })
    expect(issues.shoulderRaised).toBeGreaterThanOrEqual(1)
    expect(issues.slouch).toBeLessThan(1)
    expect(issues.headForward).toBeLessThan(1)
    expect(issues.shoulderTilt).toBeLessThan(1)
  })

  it('엉덩이가 안 보여도 어깨 들림을 잡는다', () => {
    const issues = levelsOf({ shoulderLift: 0.04 }, { hipsVisible: false })
    expect(issues.shoulderRaised).toBeGreaterThanOrEqual(1)
    expect(issues.slouch).toBeLessThan(1)
  })

  it('조금 든 정도는 문제로 보지 않는다', () => {
    expect(levelsOf({ shoulderLift: 0.01 }).shoulderRaised).toBeLessThan(1)
  })

  it('한쪽 어깨가 내려가면 어깨 기울어짐만 올라간다', () => {
    for (const tiltDeg of [6, -6]) {
      const issues = levelsOf({ tiltDeg })
      expect(issues.shoulderTilt).toBeGreaterThanOrEqual(1)
      expect(issues.shoulderRaised).toBeLessThan(1)
      expect(issues.slouch).toBeLessThan(1)
    }
    expect(levelsOf({ tiltDeg: 2 }).shoulderTilt).toBeLessThan(1)
  })

  it('원래 어깨가 기운 사람은 기준 자세에서 문제가 없다', () => {
    const issues = levelsOf({}, { tiltDeg: 5 })
    expect(issues.shoulderTilt).toBeLessThan(0.1)
  })

  it('상체를 구부리면 구부정으로 보고 어깨 들림으로 보지 않는다', () => {
    const issues = levelsOf({ leanDeg: 15 })
    expect(issues.slouch).toBeGreaterThanOrEqual(1)
    expect(issues.shoulderRaised).toBeLessThan(1)
    expect(issues.shoulderRounded).toBeLessThan(1)
  })

  it('어깨를 앞으로 말면 어깨 말림만 올라간다', () => {
    const issues = levelsOf({ shoulderRound: 0.04 })
    expect(issues.shoulderRounded).toBeGreaterThanOrEqual(1)
    expect(issues.slouch).toBeLessThan(1)
    expect(issues.shoulderRaised).toBeLessThan(1)
    expect(issues.headForward).toBeLessThan(1)
    expect(issues.shoulderTilt).toBeLessThan(1)
  })

  it('엉덩이가 안 보여도 어깨 말림을 잡는다', () => {
    expect(levelsOf({ shoulderRound: 0.04 }, { hipsVisible: false }).shoulderRounded).toBeGreaterThanOrEqual(1)
  })

  it('조금 만 정도는 문제로 보지 않는다', () => {
    expect(levelsOf({ shoulderRound: 0.01 }).shoulderRounded).toBeLessThan(1)
  })

  it('원래 어깨가 안으로 모인 사람은 기준 자세에서 문제가 없다', () => {
    expect(levelsOf({}, { shoulderRound: 0.03 }).shoulderRounded).toBeLessThan(0.1)
  })

  it('가슴을 기준보다 더 펴면 어깨 말림이 0이다', () => {
    expect(levelsOf({ shoulderRound: -0.02 }).shoulderRounded).toBe(0)
  })

  it('머리를 내밀면 거북목으로 보고 어깨 들림으로 보지 않는다', () => {
    const issues = levelsOf({ headForward: 0.08 })
    expect(issues.headForward).toBeGreaterThanOrEqual(1)
    expect(issues.shoulderRaised).toBeLessThan(1)
  })

  it('고개를 숙이면 거북목 쪽으로 본다', () => {
    const issues = levelsOf({ headPitchDeg: 25 })
    expect(issues.headForward).toBeGreaterThanOrEqual(1)
    expect(issues.shoulderRaised).toBeLessThan(1)
  })

  it('어깨를 말면서 들면 둘 다 올라간다', () => {
    // 어깨가 말렸지만 엉덩이에서 멀어졌으므로 어깨 들림도 인정한다.
    const issues = levelsOf({ shoulderRound: 0.04, shoulderLift: 0.06 })
    expect(issues.shoulderRounded).toBeGreaterThanOrEqual(1)
    expect(issues.shoulderRaised).toBeGreaterThanOrEqual(1)
  })

  it('상체를 구부리면서 어깨도 말면 구부정과 어깨 말림이 함께 올라간다', () => {
    const issues = levelsOf({ leanDeg: 15, shoulderRound: 0.04 })
    expect(issues.slouch).toBeGreaterThanOrEqual(1)
    expect(issues.shoulderRounded).toBeGreaterThanOrEqual(1)
  })

  it('심할수록 점수가 낮다', () => {
    const mild = scoreFromLevels(levelsOf({ shoulderLift: 0.03 }))
    const severe = scoreFromLevels(levelsOf({ shoulderLift: 0.07 }))
    const combined = scoreFromLevels(levelsOf({ shoulderLift: 0.07, tiltDeg: 10 }))
    expect(mild).toBeLessThan(100)
    expect(severe).toBeLessThan(mild)
    expect(combined).toBeLessThan(severe)
    expect(combined).toBeGreaterThanOrEqual(0)
  })
})

describe('assessLevels (기준 자세 없음)', () => {
  const uncalibrated = (params: Partial<SyntheticPoseParams>) => {
    const tracker = createPostureTracker(null)
    let frame = tracker.update(synthesizePose(params), 0)
    for (let i = 1; i <= 40; i++) frame = tracker.update(synthesizePose(params), i / INFERENCE_FPS)
    return frame
  }

  it('바른 자세는 문제가 없다', () => {
    const frame = uncalibrated({})
    expect(frame.calibrated).toBe(false)
    expect(frame.status).toEqual({ detected: true, issues: [], score: 100 })
  })

  it('크게 든 어깨와 기울어짐은 기본값으로도 잡는다', () => {
    expect(uncalibrated({ shoulderLift: 0.07 }).status.issues).toEqual(['shoulderRaised'])
    expect(uncalibrated({ tiltDeg: 9 }).status.issues).toEqual(['shoulderTilt'])
  })

  it('깊이 지표는 기준 자세 없이는 판정하지 않는다', () => {
    expect(uncalibrated({ headForward: 0.08 }).status.issues).not.toContain('headForward')
  })

  it('어깨 말림은 체형 차이가 커서 기준 자세 없이는 판정하지 않는다', () => {
    expect(uncalibrated({ shoulderRound: 0.05 }).status.issues).toEqual([])
  })
})

describe('createPostureTracker', () => {
  const dt = 1 / INFERENCE_FPS

  /** 같은 자세를 seconds 동안 넣고 프레임마다의 판정을 돌려준다. */
  function run(
    tracker: ReturnType<typeof createPostureTracker>,
    params: Partial<SyntheticPoseParams> | null,
    seconds: number,
    startAt: number,
  ) {
    const statuses: PostureStatus[] = []
    const frames = Math.round(seconds / dt)
    for (let i = 0; i < frames; i++) {
      const input = params === null ? null : synthesizePose(params)
      statuses.push(tracker.update(input, startAt + i * dt).status)
    }
    return { statuses, end: startAt + frames * dt, last: statuses[statuses.length - 1] }
  }

  it('문제가 일정 시간 이어져야 올리고, 돌아온 뒤에도 잠시 유지한다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    const a = run(tracker, {}, 1, 0)
    expect(a.last).toEqual({ detected: true, issues: [], score: 100 })

    // 어깨를 든 직후에는 아직 문제로 올리지 않는다.
    const b = run(tracker, { shoulderLift: 0.05 }, POSTURE_TIMING.raiseAfterSec * 0.8, a.end)
    expect(b.statuses.every((s) => s.issues.length === 0)).toBe(true)

    const c = run(tracker, { shoulderLift: 0.05 }, 1.5, b.end)
    expect(c.last.issues).toEqual(['shoulderRaised'])
    expect(c.last.score).toBeLessThan(100)

    // 바른 자세로 돌아온 직후에는 표시를 유지하고, 조금 지나면 내린다.
    const d = run(tracker, {}, POSTURE_TIMING.clearAfterSec * 0.8, c.end)
    expect(d.last.issues).toEqual(['shoulderRaised'])
    const e = run(tracker, {}, 2, d.end)
    expect(e.last).toEqual({ detected: true, issues: [], score: 100 })
  })

  it('어깨를 만 채로 있으면 어깨 말림을 올리고, 펴면 내린다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    const a = run(tracker, { shoulderRound: 0.04 }, 3, 0)
    expect(a.last.issues).toEqual(['shoulderRounded'])
    expect(a.last.score).toBeLessThan(100)
    const b = run(tracker, {}, 3, a.end)
    expect(b.last).toEqual({ detected: true, issues: [], score: 100 })
  })

  it('짧게 튀는 프레임으로는 문제가 올라가지 않는다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    let t = run(tracker, {}, 1, 0).end
    const seen: PostureStatus[] = []
    for (let i = 0; i < 20; i++) {
      const spike = run(tracker, { shoulderLift: 0.08 }, 0.25, t)
      const rest = run(tracker, {}, 0.6, spike.end)
      seen.push(...spike.statuses, ...rest.statuses)
      t = rest.end
    }
    expect(seen.every((s) => s.issues.length === 0)).toBe(true)
  })

  it('기준 근처에서 흔들려도 판정이 깜빡이지 않는다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    let t = run(tracker, {}, 1, 0).end
    const seen: PostureStatus[] = []
    // 올림 기준 바로 위아래(약 10~14% 감소)를 프레임마다 오간다.
    for (let i = 0; i < 120; i++) {
      const lift = i % 2 === 0 ? 0.021 : 0.027
      seen.push(tracker.update(synthesizePose({ shoulderLift: lift }), t).status)
      t += dt
    }
    let flips = 0
    for (let i = 1; i < seen.length; i++) {
      if (seen[i].issues.length !== seen[i - 1].issues.length) flips++
    }
    expect(flips).toBeLessThanOrEqual(1)
  })

  it('사람이 잠깐 사라지면 판정을 유지하고, 오래 사라지면 미감지로 바꾼다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    const a = run(tracker, { tiltDeg: 8 }, 3, 0)
    expect(a.last.issues).toEqual(['shoulderTilt'])

    const b = run(tracker, null, POSTURE_TIMING.lostAfterSec * 0.5, a.end)
    expect(b.last.detected).toBe(true)
    expect(b.last.issues).toEqual(['shoulderTilt'])

    const c = run(tracker, null, 1, b.end)
    expect(c.last).toEqual({ detected: false, issues: [], score: 0 })

    const d = run(tracker, {}, 0.5, c.end)
    expect(d.last).toEqual({ detected: true, issues: [], score: 100 })
  })

  it('옆을 보는 동안은 직전 판정을 유지한다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    const a = run(tracker, { tiltDeg: 8 }, 3, 0)
    expect(a.last.issues).toEqual(['shoulderTilt'])

    const b = run(tracker, { turnDeg: 45 }, 1, a.end)
    expect(b.last.detected).toBe(true)
    expect(b.last.issues).toEqual(['shoulderTilt'])

    const c = run(tracker, { turnDeg: 45 }, POSTURE_TIMING.notFrontalClearSec, b.end)
    expect(c.last.issues).toEqual([])
  })

  it('기준 자세를 바꾸면 그 자세가 새 기준이 된다', () => {
    const tracker = createPostureTracker(neutralBaseline())
    expect(run(tracker, { tiltDeg: 8 }, 3, 0).last.issues).toEqual(['shoulderTilt'])
    tracker.setBaseline(neutralBaseline({ tiltDeg: 8 }))
    expect(run(tracker, { tiltDeg: 8 }, 3, 10).last).toEqual({ detected: true, issues: [], score: 100 })
  })
})

describe('statusChanged', () => {
  const base: PostureStatus = { detected: true, issues: ['slouch'], score: 80 }

  it('처음이거나 문제 목록·감지 여부가 바뀌면 true', () => {
    expect(statusChanged(null, base)).toBe(true)
    expect(statusChanged(base, { ...base, issues: [] })).toBe(true)
    expect(statusChanged(base, { ...base, issues: ['headForward'] })).toBe(true)
    expect(statusChanged(base, { detected: false, issues: [], score: 0 })).toBe(true)
  })

  it('점수만 조금 바뀌면 false, 5점 이상 바뀌면 true', () => {
    expect(statusChanged(base, { ...base, score: 78 })).toBe(false)
    expect(statusChanged(base, { ...base, score: 74 })).toBe(true)
  })
})

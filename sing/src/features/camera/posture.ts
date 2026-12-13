/**
 * 자세 판정. 전부 순수 함수라 카메라 없이 합성 랜드마크로 테스트한다.
 *
 * 흐름: 랜드마크 → 지표(computeMetrics) → 기준 자세와의 차이(measureDeviations)
 *      → 문제별 수준(assessLevels) → 시간 평활·지속 판정(createPostureTracker) → PostureStatus
 *
 * 정면 카메라 한 대로 볼 수 있는 것과 없는 것:
 * - 어깨 들림, 어깨 기울어짐은 화면의 x, y만으로 계산해 믿을 만하다.
 * - 어깨 말림은 어깨가 앞으로 말리면 정면에서 본 어깨 너비가 좁아지는 것으로 본다.
 *   체형마다 어깨 너비가 달라서 기준 자세가 있어야 판정한다.
 * - 거북목, 구부정은 앞뒤 깊이(z)가 필요하다. z는 모델이 추정한 값이라 흔들리므로
 *   기준 자세와의 "변화량"만 쓰고, 정면에서 보이는 보조 지표(상체 길이)를 함께 쓴다.
 *   구부정은 엉덩이가 화면에 보여야 판정한다.
 */
import type { PostureIssue, PostureStatus } from '../../core/types'
import { POSTURE_THRESHOLDS, POSTURE_TIMING, SCORE_WEIGHTS } from './config'
import { LANDMARK_COUNT, LM, type Point3, type PoseInput } from './landmarks'

/** 한 프레임에서 뽑은 자세 지표. 길이는 전부 비율이라 카메라와의 거리에 영향받지 않는다. */
export interface PostureMetrics {
  /** 귀–어깨 세로 거리 / 어깨 너비. 어깨가 들리면 줄어든다. */
  neck: number
  /** 어깨선 기울기(도). +면 사람 기준 왼쪽 어깨가 더 낮다. */
  tilt: number
  /** 어깨 너비 / 귀 간격. 어깨가 앞으로 말리면 줄어든다. */
  shoulderOpen: number
  /** (코 높이 − 귀 높이) / 귀 간격. 고개를 숙이면 커진다. */
  headPitch: number
  /** 머리가 어깨보다 카메라 쪽으로 나온 정도 / 어깨 너비(깊이 추정값). */
  headDepth: number
  /** 어깨–엉덩이 세로 길이 / 어깨 너비. 엉덩이가 안 보이면 null. */
  torso: number | null
  /** 엉덩이→어깨 선이 카메라 쪽으로 기운 각도(도, 깊이 추정값). 엉덩이가 안 보이면 null. */
  torsoLean: number | null
  /** 코가 두 귀 중앙에서 벗어난 정도 / 귀 간격. 고개를 돌리면 커진다. */
  headYaw: number
  /** 두 어깨의 깊이 차 / 어깨 너비. 몸을 돌리면 커진다. */
  bodyTurn: number
  /** 판정할 수 있을 만큼 정면을 보고 있는지 */
  frontal: boolean
}

/** 바른 자세일 때의 지표. null인 항목은 비교하지 않는다. */
export interface PostureBaseline {
  neck: number
  tilt: number
  shoulderOpen: number | null
  headPitch: number | null
  headDepth: number | null
  torso: number | null
  torsoLean: number | null
  /** 사용자가 직접 잡은 기준인지(false면 평균 체형 기본값) */
  calibrated: boolean
  /** ISO 8601 */
  savedAt?: string
}

/**
 * 기준 자세를 잡지 않았을 때 쓰는 평균 체형 값.
 * 체형 차이가 큰 지표(어깨 너비 비, 깊이)는 비교하지 않고, 기준값에도 여유를 곱한다.
 */
export const DEFAULT_BASELINE: PostureBaseline = {
  neck: 0.5,
  tilt: 0,
  shoulderOpen: null,
  headPitch: null,
  headDepth: null,
  torso: null,
  torsoLean: null,
  calibrated: false,
}

/** 기준 자세에서 나쁜 쪽으로 벗어난 양. 0 이하면 기준보다 좋거나 같다. */
export interface PostureDeviations {
  /** 귀–어깨 거리가 줄어든 비율 */
  neckDrop: number
  /** 어깨선이 기준에서 벗어난 각도(도, 부호 있음. +면 왼쪽 어깨가 내려감) */
  tiltSigned: number
  headDepth: number | null
  headPitch: number | null
  torsoLean: number | null
  /** 상체 길이가 줄어든 비율(음수면 늘어남 = 어깨가 올라감) */
  torsoShrink: number | null
  /** 어깨 너비 비가 줄어든 비율 */
  shoulderNarrow: number | null
}

/** 판정에 쓰는 신호 이름 */
export type PostureSignal =
  | 'neckDrop'
  | 'tilt'
  | 'headDepth'
  | 'headPitch'
  | 'torsoLean'
  | 'torsoShrink'
  | 'shoulderNarrow'

export const ISSUE_ORDER: readonly PostureIssue[] = [
  'shoulderRaised',
  'shoulderRounded',
  'slouch',
  'headForward',
  'shoulderTilt',
]

/** 수준 1.0 = 문제로 올리는 기준, OFF_LEVEL = 해제 기준 */
export const OFF_LEVEL = 0.67

export interface PostureLevels {
  /** 신호별 수준(0 = 기준 자세, 1 = 올림 기준) */
  signals: Record<PostureSignal, number>
  /** 문제별 수준 */
  issues: Record<PostureIssue, number>
}

function visible(p: Point3 | undefined, min: number): p is Point3 {
  return p !== undefined && (p.visibility ?? 1) >= min
}

function mid(a: Point3, b: Point3): Point3 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 }
}

const DEG = 180 / Math.PI

/**
 * 랜드마크에서 자세 지표를 계산한다.
 * 귀와 어깨가 안 보이거나 사람이 너무 작게 잡히면 null(판정 불가).
 */
export function computeMetrics(input: PoseInput): PostureMetrics | null {
  const { image, world, aspect } = input
  if (image.length < LANDMARK_COUNT) return null
  const min = POSTURE_THRESHOLDS.minVisibility

  const earL = image[LM.leftEar]
  const earR = image[LM.rightEar]
  const shL = image[LM.leftShoulder]
  const shR = image[LM.rightShoulder]
  const nose = image[LM.nose]
  if (!visible(earL, min) || !visible(earR, min) || !visible(shL, min) || !visible(shR, min) || !visible(nose, min)) {
    return null
  }

  // x에 가로세로 비를 곱해 x, y를 같은 단위(영상 높이 = 1)로 맞춘다.
  const shDx = (shL.x - shR.x) * aspect
  const shDy = shL.y - shR.y
  const shoulderWidth = Math.hypot(shDx, shDy)
  const earWidth = Math.hypot((earL.x - earR.x) * aspect, earL.y - earR.y)
  if (shoulderWidth < 0.04 || earWidth < 0.01) return null

  const earMid = mid(earL, earR)
  const shMid = mid(shL, shR)

  const neck = (shMid.y - earMid.y) / shoulderWidth
  const tilt = Math.atan2(shDy, Math.abs(shDx)) * DEG
  const shoulderOpen = shoulderWidth / earWidth
  const headPitch = (nose.y - earMid.y) / earWidth
  const headYaw = ((nose.x - earMid.x) * aspect) / earWidth

  // 깊이: world 랜드마크(미터)가 있으면 그것을, 없으면 이미지 z(가로 폭과 같은 단위)를 쓴다.
  // 두 좌표계 모두 z가 작을수록 카메라에 가깝다.
  const useWorld = world !== undefined && world.length >= LANDMARK_COUNT
  const depth = useWorld ? world : image
  const depthScale = useWorld ? 1 : aspect
  const dEarMid = mid(depth[LM.leftEar], depth[LM.rightEar])
  const dShL = depth[LM.leftShoulder]
  const dShR = depth[LM.rightShoulder]
  const dShMid = mid(dShL, dShR)
  const depthShoulderWidth = useWorld
    ? Math.hypot(dShL.x - dShR.x, dShL.y - dShR.y, dShL.z - dShR.z)
    : shoulderWidth
  const headDepth = ((dShMid.z - dEarMid.z) * depthScale) / depthShoulderWidth
  const bodyTurn = (Math.abs(dShL.z - dShR.z) * depthScale) / depthShoulderWidth

  let torso: number | null = null
  let torsoLean: number | null = null
  const hipL = image[LM.leftHip]
  const hipR = image[LM.rightHip]
  if (visible(hipL, min) && visible(hipR, min)) {
    const hipMid = mid(hipL, hipR)
    torso = (hipMid.y - shMid.y) / shoulderWidth
    const dHipMid = mid(depth[LM.leftHip], depth[LM.rightHip])
    const up = dHipMid.y - dShMid.y
    const forward = (dHipMid.z - dShMid.z) * depthScale
    torsoLean = Math.atan2(forward, up) * DEG
  }

  const frontal =
    Math.abs(headYaw) <= POSTURE_THRESHOLDS.maxHeadYaw && bodyTurn <= POSTURE_THRESHOLDS.maxBodyTurn

  return { neck, tilt, shoulderOpen, headPitch, headDepth, torso, torsoLean, headYaw, bodyTurn, frontal }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

/**
 * 바른 자세로 서 있는 동안 모은 지표에서 기준 자세를 만든다(지표별 중앙값).
 * 정면 프레임이 minSamples보다 적으면 null.
 */
export function buildBaseline(samples: PostureMetrics[], minSamples: number): PostureBaseline | null {
  const usable = samples.filter((s) => s.frontal)
  if (usable.length < minSamples) return null

  // 엉덩이처럼 보였다 안 보였다 하는 항목은 절반 이상 잡혔을 때만 기준으로 삼는다.
  const optional = (pick: (m: PostureMetrics) => number | null): number | null => {
    const values = usable.map(pick).filter((v): v is number => v !== null)
    return values.length * 2 >= usable.length ? median(values) : null
  }

  return {
    neck: median(usable.map((s) => s.neck)),
    tilt: median(usable.map((s) => s.tilt)),
    shoulderOpen: median(usable.map((s) => s.shoulderOpen)),
    headPitch: median(usable.map((s) => s.headPitch)),
    headDepth: median(usable.map((s) => s.headDepth)),
    torso: optional((s) => s.torso),
    torsoLean: optional((s) => s.torsoLean),
    calibrated: true,
  }
}

/** 현재 지표가 기준 자세에서 나쁜 쪽으로 얼마나 벗어났는지 계산한다. */
export function measureDeviations(m: PostureMetrics, b: PostureBaseline): PostureDeviations {
  const diff = (now: number | null, base: number | null) => (now === null || base === null ? null : now - base)
  const shrink = (now: number | null, base: number | null) =>
    now === null || base === null || base <= 0 ? null : 1 - now / base

  return {
    neckDrop: b.neck > 0 ? 1 - m.neck / b.neck : 0,
    tiltSigned: m.tilt - b.tilt,
    headDepth: diff(m.headDepth, b.headDepth),
    headPitch: diff(m.headPitch, b.headPitch),
    torsoLean: diff(m.torsoLean, b.torsoLean),
    torsoShrink: shrink(m.torso, b.torso),
    shoulderNarrow: shrink(m.shoulderOpen, b.shoulderOpen),
  }
}

/** 벗어난 양을 수준으로 바꾼다: off 기준 → OFF_LEVEL, on 기준 → 1. */
function toLevel(value: number | null, threshold: { on: number; off: number }, slack: number): number {
  if (value === null || value <= 0) return 0
  const on = threshold.on * slack
  const off = threshold.off * slack
  if (value <= off) return (value / off) * OFF_LEVEL
  return OFF_LEVEL + ((value - off) / (on - off)) * (1 - OFF_LEVEL)
}

/** 벗어난 양을 문제별 수준으로 묶는다. */
export function assessLevels(d: PostureDeviations, calibrated: boolean): PostureLevels {
  const t = POSTURE_THRESHOLDS
  const slack = calibrated ? 1 : t.uncalibratedSlack

  const signals: Record<PostureSignal, number> = {
    neckDrop: toLevel(d.neckDrop, t.shoulderRaised, slack),
    tilt: toLevel(Math.abs(d.tiltSigned), t.shoulderTilt, slack),
    headDepth: toLevel(d.headDepth, t.headForwardDepth, slack),
    headPitch: toLevel(d.headPitch, t.headPitch, slack),
    torsoLean: toLevel(d.torsoLean, t.torsoLean, slack),
    torsoShrink: toLevel(d.torsoShrink, t.torsoShrink, slack),
    shoulderNarrow: toLevel(d.shoulderNarrow, t.shoulderNarrow, slack),
  }

  const headForward = Math.max(signals.headDepth, signals.headPitch)
  // 어깨 말림과 구부정은 따로 본다: 허리는 세웠는데 어깨만 말린 자세와, 상체 전체가 굽은 자세는 고칠 곳이 다르다.
  const shoulderRounded = signals.shoulderNarrow
  const slouch = Math.max(signals.torsoLean, signals.torsoShrink)

  // 귀–어깨 거리는 어깨가 올라가도, 머리가 앞으로 내려가도 줄어든다.
  // 거북목·구부정·어깨 말림으로 설명되면 어깨 들림으로 보지 않는다.
  // 다만 상체가 길어졌다면(어깨가 엉덩이에서 멀어짐) 어깨가 실제로 올라간 것이다.
  let shoulderRaised = signals.neckDrop
  const explainedByPosture = headForward >= 1 || slouch >= 1 || shoulderRounded >= 1
  const torsoGrew = d.torsoShrink !== null && d.torsoShrink < -0.02
  if (explainedByPosture && !torsoGrew) {
    shoulderRaised = Math.min(shoulderRaised, OFF_LEVEL * 0.9)
  }

  return {
    signals,
    issues: { shoulderRaised, shoulderRounded, slouch, headForward, shoulderTilt: signals.tilt },
  }
}

/** 문제별 수준에서 0~100 점수를 낸다. 수준 0.5까지는 감점이 없고 2에서 최대로 깎는다. */
export function scoreFromLevels(issues: Record<PostureIssue, number>): number {
  let penalty = 0
  for (const issue of ISSUE_ORDER) {
    const amount = Math.min(1, Math.max(0, (issues[issue] - 0.5) / 1.5))
    penalty += amount * SCORE_WEIGHTS[issue]
  }
  return Math.round(100 - penalty)
}

/** 판정 결과와 화면·디버그용 부가 정보 */
export interface PostureFrame {
  status: PostureStatus
  /** 평활한 지표(사람이 안 잡히면 null) */
  metrics: PostureMetrics | null
  /** 이번 프레임의 평활 전 지표(기준 자세 수집용). 판정할 수 없는 프레임이면 null. */
  raw: PostureMetrics | null
  deviations: PostureDeviations | null
  levels: PostureLevels | null
  /** 정면을 보고 있어 이번 프레임을 판정에 썼는지 */
  frontal: boolean
  /** 사용자가 잡은 기준 자세와 비교했는지 */
  calibrated: boolean
}

export interface PostureTracker {
  /**
   * 추론 결과 한 번을 넣고 판정을 받는다.
   * @param input 사람이 없으면 null
   * @param timeSec 단조 증가하는 시각(초)
   */
  update(input: PoseInput | null, timeSec: number): PostureFrame
  /** 기준 자세를 바꾼다(null이면 기본값). 진행 중인 판정은 초기화된다. */
  setBaseline(baseline: PostureBaseline | null): void
  reset(): void
}

const EMPTY_STATUS: PostureStatus = { detected: false, issues: [], score: 0 }

const SMOOTHED_KEYS = ['neck', 'tilt', 'shoulderOpen', 'headPitch', 'headDepth', 'torso', 'torsoLean'] as const

interface IssueTimer {
  active: boolean
  /** 상태를 뒤집을 조건이 시작된 시각 */
  since: number | null
}

/**
 * 시간 평활과 지속 판정을 맡는 상태 기계.
 * - 지표를 지수평활한다.
 * - 올림 기준을 raiseAfterSec 동안 넘어야 문제로 올리고, 해제 기준 아래로 clearAfterSec 동안 있어야 내린다.
 * - 사람이 잠깐 사라지거나 옆을 보면 직전 판정을 유지한다.
 */
export function createPostureTracker(initialBaseline: PostureBaseline | null = null): PostureTracker {
  let baseline = initialBaseline ?? DEFAULT_BASELINE
  let smoothed: PostureMetrics | null = null
  let lastTime: number | null = null
  let lostSince: number | null = null
  let notFrontalSince: number | null = null
  let detected = false
  let score = 0
  let lastDeviations: PostureDeviations | null = null
  let lastLevels: PostureLevels | null = null
  const timers = new Map<PostureIssue, IssueTimer>()

  const clearTimers = () => {
    for (const issue of ISSUE_ORDER) timers.set(issue, { active: false, since: null })
  }
  clearTimers()

  const reset = () => {
    smoothed = null
    lastTime = null
    lostSince = null
    notFrontalSince = null
    detected = false
    score = 0
    lastDeviations = null
    lastLevels = null
    clearTimers()
  }

  const activeIssues = () => ISSUE_ORDER.filter((issue) => timers.get(issue)!.active)

  const frame = (frontal: boolean, raw: PostureMetrics | null): PostureFrame => ({
    status: detected ? { detected: true, issues: activeIssues(), score } : EMPTY_STATUS,
    metrics: detected ? smoothed : null,
    raw,
    deviations: detected ? lastDeviations : null,
    levels: detected ? lastLevels : null,
    frontal,
    calibrated: baseline.calibrated,
  })

  const smooth = (raw: PostureMetrics, dt: number | null) => {
    if (smoothed === null || dt === null) {
      smoothed = { ...raw }
      return
    }
    const alpha = 1 - Math.exp(-dt / POSTURE_TIMING.smoothingSec)
    const next: PostureMetrics = { ...raw }
    for (const key of SMOOTHED_KEYS) {
      const prev = smoothed[key]
      const now = raw[key]
      // 새로 보이기 시작한 항목은 그 값에서 시작하고, 안 보이는 항목은 비운다.
      next[key] = (now === null || prev === null ? now : prev + (now - prev) * alpha) as number
    }
    smoothed = next
  }

  const stepTimers = (levels: Record<PostureIssue, number>, t: number) => {
    for (const issue of ISSUE_ORDER) {
      const timer = timers.get(issue)!
      const level = levels[issue]
      const wantsFlip = timer.active ? level < OFF_LEVEL : level >= 1
      if (!wantsFlip) {
        timer.since = null
        continue
      }
      timer.since ??= t
      const hold = timer.active ? POSTURE_TIMING.clearAfterSec : POSTURE_TIMING.raiseAfterSec
      if (t - timer.since >= hold) {
        timer.active = !timer.active
        timer.since = null
      }
    }
  }

  const update = (input: PoseInput | null, t: number): PostureFrame => {
    const raw = input ? computeMetrics(input) : null

    if (raw === null) {
      lostSince ??= t
      const lostFor = t - lostSince
      if (lostFor >= POSTURE_TIMING.lostAfterSec) {
        detected = false
        clearTimers()
      }
      if (lostFor >= POSTURE_TIMING.resetAfterSec) {
        smoothed = null
        lastTime = null
      }
      return frame(false, null)
    }
    lostSince = null

    if (!raw.frontal) {
      // 옆을 보는 동안은 판정을 멈추고 직전 상태를 유지한다. 오래 이어지면 문제 표시만 내린다.
      notFrontalSince ??= t
      if (t - notFrontalSince >= POSTURE_TIMING.notFrontalClearSec) clearTimers()
      if (!detected) {
        detected = true
        score = 100
      }
      lastTime = null
      for (const issue of ISSUE_ORDER) timers.get(issue)!.since = null
      return frame(false, raw)
    }
    notFrontalSince = null

    smooth(raw, lastTime === null ? null : t - lastTime)
    lastTime = t
    detected = true

    lastDeviations = measureDeviations(smoothed!, baseline)
    lastLevels = assessLevels(lastDeviations, baseline.calibrated)
    score = scoreFromLevels(lastLevels.issues)
    stepTimers(lastLevels.issues, t)
    return frame(true, raw)
  }

  return {
    update,
    reset,
    setBaseline(next) {
      baseline = next ?? DEFAULT_BASELINE
      reset()
    },
  }
}

/** onPosture를 다시 부를 만큼 판정이 달라졌는지(문제 목록·감지 여부가 바뀌었거나 점수가 5점 이상 변함). */
export function statusChanged(prev: PostureStatus | null, next: PostureStatus): boolean {
  if (prev === null) return true
  if (prev.detected !== next.detected) return true
  if (prev.issues.length !== next.issues.length) return true
  if (prev.issues.some((issue, i) => issue !== next.issues[i])) return true
  return Math.abs(prev.score - next.score) >= 5
}

/** 단독 화면의 판정 표시: 지금 보여 줄 큰 문장 한 줄과 항목별 게이지 값을 고른다(순수 함수). */
import type { PostureIssue, PostureStatus } from '../../core/types'
import { isFailure, PHASE_HEADLINE, type CameraPhase } from './cameraState'
import { coachingFor, coachingHeadline, GOOD_POSTURE } from './coaching'
import { ISSUE_ORDER, OFF_LEVEL, type PostureFrame } from './posture'

/**
 * 문장의 성격.
 * idle: 꺼짐·대기, busy: 준비 중, error: 켤 수 없음, prompt: 사용자가 움직여야 함,
 * issue: 고칠 자세가 있음, good: 바른 자세
 */
export type ReadoutTone = 'idle' | 'busy' | 'error' | 'prompt' | 'issue' | 'good'

export interface Readout {
  tone: ReadoutTone
  /** 멀리서 읽는 한 문장 */
  headline: string
  /** 보조 설명. 미리보기 안에 이미 안내가 있으면 null */
  detail: string | null
}

export interface ReadoutInput {
  /** 카메라 스위치가 켜져 있는지 */
  enabled: boolean
  /** 영상 입력이 정해졌는지(파일 입력은 파일을 고르기 전까지 false) */
  hasSource: boolean
  /** 기준 자세를 잡는 중인지 */
  calibrating: boolean
  phase: CameraPhase
  status: PostureStatus | null
  frame: PostureFrame | undefined
}

/** 올라와 있는 문제 중 기준을 가장 많이 넘은 것. 한 번에 하나만 고치게 한다. */
export function topIssue(status: PostureStatus, frame: PostureFrame | undefined): PostureIssue | null {
  let top: PostureIssue | null = null
  let topLevel = -Infinity
  for (const issue of status.issues) {
    const level = frame?.levels?.issues[issue] ?? 0
    if (level > topLevel) {
      top = issue
      topLevel = level
    }
  }
  return top
}

export function readoutFor({ enabled, hasSource, calibrating, phase, status, frame }: ReadoutInput): Readout {
  if (!enabled) {
    return { tone: 'idle', headline: '카메라가 꺼져 있어요', detail: '카메라를 켜면 노래할 때의 자세를 봐 드려요.' }
  }
  if (!hasSource) {
    return {
      tone: 'idle',
      headline: '테스트할 파일을 골라 주세요',
      detail: '아래 테스트 입력에서 이미지나 영상 파일을 고르면 판정을 시작해요.',
    }
  }
  if (isFailure(phase)) return { tone: 'error', headline: PHASE_HEADLINE[phase], detail: null }
  if (phase !== 'running') return { tone: 'busy', headline: PHASE_HEADLINE[phase], detail: null }
  if (!status?.detected) {
    return {
      tone: 'prompt',
      headline: '화면 안으로 들어와 주세요',
      detail: '얼굴과 양쪽 어깨가 보이게 서 주세요.',
    }
  }
  if (calibrating) {
    return {
      tone: 'prompt',
      headline: '기준 자세를 잡고 있어요',
      detail: '어깨에 힘을 빼고 바르게 서서 정면을 봐 주세요.',
    }
  }
  if (frame && !frame.frontal) {
    return { tone: 'prompt', headline: '정면을 봐 주세요', detail: '옆을 보는 동안에는 판정을 잠시 멈춰요.' }
  }
  const issue = topIssue(status, frame)
  if (issue) {
    return {
      tone: 'issue',
      headline: coachingHeadline(issue, frame?.levels ?? null),
      detail: coachingFor(issue, frame?.levels ?? null, frame?.deviations ?? null),
    }
  }
  return { tone: 'good', headline: GOOD_POSTURE.headline, detail: GOOD_POSTURE.detail }
}

/**
 * 게이지 한 칸의 상태.
 * idle: 판정 전, unavailable: 기준 자세가 없어 못 봄, hidden: 필요한 부위가 화면에 안 보여 못 봄,
 * ok: 여유 있음, near: 기준에 가까움, over: 문제로 올라감
 */
export type MeterState = 'idle' | 'unavailable' | 'hidden' | 'ok' | 'near' | 'over'

export interface IssueMeter {
  issue: PostureIssue
  /** 게이지를 채울 비율(0–1) */
  fill: number
  state: MeterState
}

/** 게이지 끝에 해당하는 수준. 수준 1.0(문제로 올리는 기준)이 3분의 2 지점에 온다. */
export const METER_MAX_LEVEL = 1.5
/** 게이지에서 기준선이 놓이는 위치(0–1) */
export const METER_THRESHOLD = 1 / METER_MAX_LEVEL

export const METER_STATE_LABEL: Record<MeterState, string> = {
  idle: '–',
  unavailable: '기준 필요',
  hidden: '허리 안 보임',
  ok: '좋음',
  near: '주의',
  over: '교정 필요',
}

/** 기준 자세가 있어야만 볼 수 있는 항목(깊이·체형 신호에 기댄다) */
const NEEDS_BASELINE: readonly PostureIssue[] = ['shoulderRounded', 'slouch', 'headForward']

/** 항목별 게이지. live가 false면(꺼짐, 준비 중, 사람 없음) 모두 빈 칸으로 둔다. */
export function issueMeters(status: PostureStatus | null, frame: PostureFrame | undefined, live: boolean): IssueMeter[] {
  return ISSUE_ORDER.map((issue): IssueMeter => {
    const levels = frame?.levels
    if (!live || !frame || !levels || !status?.detected) return { issue, fill: 0, state: 'idle' }
    if (!frame.calibrated && NEEDS_BASELINE.includes(issue)) return { issue, fill: 0, state: 'unavailable' }
    // 구부정은 어깨–엉덩이 선으로 본다. 엉덩이가 안 보이면(또는 기준 자세에 없으면) 0으로 보이지 않게 따로 알린다.
    const d = frame.deviations
    if (issue === 'slouch' && d && d.torsoLean === null && d.torsoShrink === null) {
      return { issue, fill: 0, state: 'hidden' }
    }
    const level = Math.max(0, levels.issues[issue])
    const fill = Math.min(1, level / METER_MAX_LEVEL)
    if (status.issues.includes(issue)) return { issue, fill, state: 'over' }
    return { issue, fill, state: level >= OFF_LEVEL ? 'near' : 'ok' }
  })
}

/** 문제별 이름과 코칭 문구 */
import type { PostureIssue } from '../../core/types'
import type { PostureDeviations, PostureLevels, PostureSignal } from './posture'

export const ISSUE_LABEL: Record<PostureIssue, string> = {
  shoulderRaised: '어깨 들림',
  shoulderRounded: '어깨 말림',
  slouch: '구부정',
  headForward: '거북목',
  shoulderTilt: '어깨 기울어짐',
}

export const SIGNAL_LABEL: Record<PostureSignal, string> = {
  neckDrop: '귀–어깨 거리 감소',
  tilt: '어깨선 기울기',
  headDepth: '머리 앞으로 나옴(깊이)',
  headPitch: '고개 숙임',
  torsoLean: '상체 앞 기울기(깊이)',
  torsoShrink: '상체 길이 감소',
  shoulderNarrow: '어깨 너비 감소',
}

/**
 * 지금 자세에 맞는 한 줄 코칭.
 * 같은 문제라도 어떤 신호에서 나왔는지에 따라 문구를 바꾼다(예: 거북목이 고개 숙임에서 나왔으면 시선 올리기).
 */
export function coachingFor(
  issue: PostureIssue,
  levels: PostureLevels | null,
  deviations: PostureDeviations | null,
): string {
  const s = levels?.signals
  switch (issue) {
    case 'shoulderRaised':
      return '어깨에 힘을 빼고 툭 내려놓으세요. 숨은 가슴이 아니라 배와 옆구리로 들이마셔요.'
    case 'shoulderTilt': {
      if (!deviations) return '양쪽 어깨 높이를 맞추세요.'
      const side = deviations.tiltSigned > 0 ? '왼쪽' : '오른쪽'
      return `${side} 어깨가 내려갔어요. 양쪽 어깨 높이를 맞추고 체중을 두 발에 고르게 실으세요.`
    }
    case 'headForward':
      if (s && s.headPitch > s.headDepth) return '고개가 숙여졌어요. 턱을 살짝 당기고 시선은 정면에 두세요.'
      return '머리가 앞으로 나왔어요. 정수리를 위로 끌어올리듯 목을 길게 세우세요.'
    case 'shoulderRounded':
      return '어깨가 안으로 말렸어요. 어깨를 뒤로 돌려 내리고 가슴을 펴세요.'
    case 'slouch':
      return '상체가 굽었어요. 허리를 세우고 가슴을 열어 숨이 들어갈 자리를 만드세요.'
  }
}

/**
 * 멀리서도 한눈에 읽히는 짧은 지시. 자세한 설명은 coachingFor가 맡는다.
 * 같은 문제라도 원인 신호에 따라 고칠 곳이 달라진다.
 */
export function coachingHeadline(issue: PostureIssue, levels: PostureLevels | null): string {
  const s = levels?.signals
  switch (issue) {
    case 'shoulderRaised':
      return '어깨를 내려놓으세요'
    case 'shoulderTilt':
      return '양쪽 어깨 높이를 맞추세요'
    case 'headForward':
      return s && s.headPitch > s.headDepth ? '시선을 정면으로 올리세요' : '목을 길게 세우세요'
    case 'shoulderRounded':
      return '어깨와 가슴을 펴세요'
    case 'slouch':
      return '허리를 세우세요'
  }
}

export const GOOD_POSTURE = {
  headline: '좋은 자세예요',
  detail: '이대로 편하게 호흡하세요.',
} as const

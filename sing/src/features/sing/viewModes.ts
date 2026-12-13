import type { PostureIssue, Technique } from '../../core/types'
import type { Grade } from './judge'

/** 노래 중 화면의 보기. 전체는 음정 띠와 가사를, 가사는 음정 띠를 감추고 가사만 보여 준다. */
export type ViewMode = 'all' | 'lyrics'

export const VIEW_MODES: { id: ViewMode; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'lyrics', label: '가사' },
]

export const TECHNIQUE_LABELS: Record<Technique, string> = {
  bendUp: '올림음',
  bendDown: '내림음',
  vibrato: '바이브레이션',
  longTone: '롱톤',
}

export const GRADE_LABELS: Record<Grade, string> = {
  perfect: 'Perfect',
  great: 'Great',
  good: 'Good',
  bad: 'Bad',
}

export const POSTURE_HINTS: Record<PostureIssue, string> = {
  shoulderRaised: '어깨 힘을 빼세요',
  shoulderRounded: '어깨와 가슴을 펴세요',
  slouch: '허리를 펴세요',
  headForward: '턱을 당기세요',
  shoulderTilt: '어깨 높이를 맞추세요',
}

export const RATE_OPTIONS = [0.5, 0.75, 1, 1.25]

export function formatRate(rate: number): string {
  return `${rate}배`
}

export function formatTranspose(semitones: number): string {
  if (semitones === 0) return '원키'
  return semitones > 0 ? `+${semitones}` : `−${Math.abs(semitones)}`
}

/** 62.4 -> "1:02" */
export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

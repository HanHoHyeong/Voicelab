import { midiToNoteName } from '../../core/music'

/** 0 → "원키", -3 → "−3", 2 → "+2" */
export function keyLabel(semitones: number): string {
  if (semitones === 0) return '원키'
  return semitones > 0 ? `+${semitones}` : `−${-semitones}`
}

/** 0 → "원키 그대로", -3 → "3키 낮춤", 2 → "2키 올림" */
export function keyChangeText(semitones: number): string {
  if (semitones === 0) return '원키 그대로'
  return semitones > 0 ? `${semitones}키 올림` : `${-semitones}키 낮춤`
}

/** 음역 폭: 19 → "1옥타브 7반음" */
export function spanText(lowMidi: number, highMidi: number): string {
  const span = Math.max(0, Math.round(highMidi - lowMidi))
  const octaves = Math.floor(span / 12)
  const rest = span % 12
  if (octaves === 0) return `${rest}반음`
  return rest === 0 ? `${octaves}옥타브` : `${octaves}옥타브 ${rest}반음`
}

export function rangeText(lowMidi: number, highMidi: number): string {
  return `${midiToNoteName(lowMidi)}~${midiToNoteName(highMidi)}`
}

/** 곡 시간(초) → "0:42" */
export function songTimeText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** ISO 시각 → "12월 3일 14:05" */
export function dateText(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
}

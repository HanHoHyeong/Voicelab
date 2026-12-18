import type { Song, Technique } from '../../core/types'

/**
 * 가사지 표현 층(src/data/local/<곡>/sheet.json, scripts/import-lyric-sheet.mjs가 쓴다).
 * 음절 번호 k는 가사가 붙은 k번째 음표다. 없으면 음표의 기법·숨으로 대신 그린다.
 */
export interface SheetEvent {
  type: string
  i0: number
  i1: number
  value: string | number | null
  /** ref: 코치가 적은 것, 그 밖(rep·auto·melody): 원곡 분석으로 보탠 것 */
  src: string
}

export interface SheetData {
  events: SheetEvent[]
  tips: { i0: number; value: string; src: string }[]
  /** 음절 세기 0~100 */
  intensity: number[]
  /** 소리 나는 대로 적은 발음 */
  pron: string[]
}

export const sheetOf = (song: Song): SheetData | null => (song as Song & { sheet?: SheetData }).sheet ?? null

/** 음절 위에 붙이는 글자 표시 */
export interface Chip {
  text: string
  kind: 'mark' | 'accent' | 'pron' | 'breath-care' | 'falsetto'
  coach: boolean
}

/** 여러 음절에 걸친 선(밑줄·윗줄) */
export type SpanKind = 'legato' | 'pitchcare' | 'falsetto' | 'cresc' | 'fade' | 'hold'

export interface SyllableMarks {
  /** 0~1, 형광펜 굵기 */
  strength: number
  chips: Chip[]
  /** 발음(소리 나는 대로). 여러 음절에 걸치면 첫 음절에만 */
  pron: { text: string; coach: boolean } | null
  accent: boolean
  breathAfter: boolean
  pauseAfter: boolean
  spans: { kind: SpanKind; first: boolean; last: boolean; coach: boolean }[]
}

const CHIP_TEXT: Record<string, string> = {
  vibrato: '〰 떨기',
  sustain: '→ 끝까지',
  staccato: '· 끊어서',
  flip: '⤴ 뒤집기',
}

const SPAN_TYPES = new Set(['legato', 'pitchcare', 'cresc', 'fade', 'hold'])
const TECH_CHIPS: Partial<Record<Technique, string>> = { bendUp: '↗ 꺾어 올리기', bendDown: '↘ 꺾어 내리기', vibrato: '〰 떨기' }

function empty(): SyllableMarks {
  return { strength: 0, chips: [], pron: null, accent: false, breathAfter: false, pauseAfter: false, spans: [] }
}

/** 표현 층: 음절 번호마다 붙일 표시 */
export function expressionMarks(song: Song): SyllableMarks[] {
  const lyricNotes = song.notes.filter((note) => note.lyric)
  const marks = lyricNotes.map(empty)
  const sheet = sheetOf(song)
  if (!sheet) {
    lyricNotes.forEach((note, k) => {
      marks[k].strength = note.dynamics ?? 0
      for (const technique of note.techniques ?? []) {
        const text = TECH_CHIPS[technique]
        if (text) marks[k].chips.push({ text, kind: 'mark', coach: true })
      }
    })
    return marks
  }
  // 세기는 곡 안에서 상대값으로 펼친다(대부분 40~60이라 그대로 쓰면 굵기 차이가 안 보인다)
  const voiced = sheet.intensity.filter((value) => value > 0).sort((a, b) => a - b)
  const low = voiced[Math.floor(voiced.length * 0.1)] ?? 0
  const high = voiced[Math.floor(voiced.length * 0.9)] ?? 100
  sheet.intensity.forEach((value, k) => {
    if (marks[k]) marks[k].strength = value <= 0 ? 0 : Math.max(0.05, Math.min(1, (value - low) / Math.max(1, high - low)))
  })
  // 발음은 가사지에 'pron'으로 적어 둔 곳만(코치가 적은 발음). 모든 음절의 소리 나는 대로 표기는 너무 많아 뺀다.
  for (const event of sheet.events) {
    const coach = event.src === 'ref'
    const at = marks[event.i0]
    if (!at) continue
    switch (event.type) {
      case 'breath':
        at.breathAfter = true
        break
      case 'pause':
        at.pauseAfter = true
        break
      case 'pron':
        if (event.value) at.pron = { text: String(event.value), coach }
        break
      case 'accent':
        for (let k = event.i0; k <= event.i1; k++) if (marks[k]) marks[k].accent = true
        if (event.value && !['강조', '포인트'].includes(String(event.value))) at.chips.push({ text: String(event.value), kind: 'accent', coach })
        else at.chips.push({ text: '강조', kind: 'accent', coach })
        break
      case 'pressure':
        at.chips.push({ text: `호흡 ${event.value}%`, kind: 'breath-care', coach })
        break
      case 'support':
        at.chips.push({ text: String(event.value ?? '힘 유지'), kind: 'breath-care', coach })
        break
      case 'cresc':
        at.chips.push({ text: '점점 세게', kind: 'accent', coach })
        break
      case 'fade':
        at.chips.push({ text: '점점 여리게', kind: 'mark', coach })
        break
      case 'hold':
        // 흰 밑줄(아래 spans)로만 보여 준다
        break
      case 'legato':
        at.chips.push({ text: '⌒ 이어서', kind: 'mark', coach })
        break
      case 'pitchcare':
        at.chips.push({ text: '음정 주의', kind: 'breath-care', coach })
        break
      case 'falsetto':
        break
      default:
        if (CHIP_TEXT[event.type]) at.chips.push({ text: CHIP_TEXT[event.type], kind: 'mark', coach })
    }
    if (SPAN_TYPES.has(event.type)) {
      const end = Math.max(event.i0, event.i1)
      for (let k = event.i0; k <= end; k++) {
        marks[k]?.spans.push({ kind: event.type as SpanKind, first: k === event.i0, last: k === end, coach })
      }
    }
  }
  return marks
}

/** 발성 층: 음절마다 가성(코치 표기 또는 확실한 측정)·두성 구역 */
export function registerMarks(song: Song): { falsetto: boolean; head: boolean }[] {
  const lyricNotes = song.notes.filter((note) => note.lyric)
  // 한 음절이 여러 음표에 걸치면 뒤 음표의 발성도 본다
  const result = lyricNotes.map(() => ({ falsetto: false, head: false }))
  let k = -1
  for (const note of song.notes) {
    if (note.lyric) k += 1
    if (k < 0) continue
    if (note.register === 'falsetto') result[k].falsetto = true
    if (note.register === 'head') result[k].head = true
  }
  for (const event of sheetOf(song)?.events ?? []) {
    if (event.type !== 'falsetto') continue
    for (let i = event.i0; i <= event.i1; i++) if (result[i]) result[i].falsetto = true
  }
  return result
}

/** 소절(가사 첫·끝 음절 번호 사이)에 걸린 코치 메모 */
export function tipsFor(song: Song, firstSyllable: number, lastSyllable: number): { value: string; coach: boolean }[] {
  return (sheetOf(song)?.tips ?? [])
    .filter((tip) => tip.i0 >= firstSyllable && tip.i0 <= lastSyllable)
    .map((tip) => ({ value: tip.value, coach: tip.src === 'ref' }))
}

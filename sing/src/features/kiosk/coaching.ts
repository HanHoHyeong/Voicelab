import type { Note, Phrase, Song } from '../../core/types'

/**
 * 곡 자료에서 소절마다 쓰이는 기술을 찾고 강의를 연결한다.
 * 곡 자료에 적힌 것(발성, 기법, 숨 자리)과 음표에서 바로 계산되는 것(긴 음, 음 도약, 세기 폭)만 쓴다.
 */
export type SkillTag = 'falsetto' | 'high' | 'passaggio' | 'longTone' | 'vibrato' | 'bend' | 'breath' | 'leap' | 'dynamics'

export const SKILL_LABELS: Record<SkillTag, string> = {
  falsetto: '가성',
  high: '고음 유지',
  passaggio: '성구 전환',
  longTone: '긴 음',
  vibrato: '비브라토',
  bend: '꺾기',
  breath: '숨자리',
  leap: '음 도약',
  dynamics: '강약',
}

/** 기술마다 볼 강의(앞이 우선) */
export const SKILL_LESSONS: Record<SkillTag, string[]> = {
  falsetto: ['falsetto', 'falsetto-slide'],
  high: ['head', 'siren'],
  passaggio: ['passaggio', 'mix', 'lip-trill'],
  longTone: ['support', 'lip-trill'],
  vibrato: ['vibrato'],
  bend: ['bend'],
  breath: ['breath', 'support'],
  leap: ['leap'],
  dynamics: ['dynamics'],
}

/** 기준(MIDI, 원키): 고음 A4, 낮은 쪽 E4 미만, 긴 음 0.9초, 도약 4도(반음 5개) */
const HIGH_MIDI = 69
const LOW_MIDI = 64
const LONG_NOTE = 0.9
const HIGH_HOLD = 0.4
const LEAP = 5
const DYNAMICS_SPAN = 0.6
const LONG_PHRASE = 7

export function notesIn(song: Song, phrase: Phrase): Note[] {
  return song.notes.filter((note) => note.start >= phrase.start - 1e-3 && note.start < phrase.end)
}

export function phraseSkills(song: Song, phrase: Phrase): SkillTag[] {
  const notes = notesIn(song, phrase)
  const tags = new Set<SkillTag>()
  if (notes.length === 0) return []
  const curated = song.notes.some((note) => note.register)
  for (let index = 0; index < notes.length; index++) {
    const note = notes[index]
    if (note.register === 'falsetto') tags.add('falsetto')
    const highHold = curated ? note.register === 'head' : note.midi >= HIGH_MIDI && note.duration >= HIGH_HOLD
    if (highHold) tags.add('high')
    if (note.duration >= LONG_NOTE || note.techniques?.includes('longTone')) tags.add('longTone')
    if (note.techniques?.includes('vibrato')) tags.add('vibrato')
    if (note.techniques?.includes('bendUp') || note.techniques?.includes('bendDown')) tags.add('bend')
    const previous = notes[index - 1]
    if (previous && note.start - (previous.start + previous.duration) < 0.3 && Math.abs(note.midi - previous.midi) >= LEAP) tags.add('leap')
  }
  const midis = notes.map((note) => note.midi)
  if (Math.min(...midis) < LOW_MIDI && Math.max(...midis) >= HIGH_MIDI) tags.add('passaggio')
  const breaths = (song.breaths ?? []).filter((time) => time > phrase.start && time < phrase.end)
  if (breaths.length > 0 || phrase.end - phrase.start >= LONG_PHRASE) tags.add('breath')
  const levels = notes.map((note) => note.dynamics ?? 0.6)
  if (Math.max(...levels) - Math.min(...levels) >= DYNAMICS_SPAN) tags.add('dynamics')
  return [...tags]
}

export interface SongSkill {
  tag: SkillTag
  /** 이 기술이 나오는 소절 번호(0부터) */
  phrases: number[]
}

/** 곡 전체에서 기술별로 나오는 소절. 많이 나오는 순서. */
export function songSkills(song: Song): SongSkill[] {
  const map = new Map<SkillTag, number[]>()
  song.phrases.forEach((phrase, index) => {
    for (const tag of phraseSkills(song, phrase)) map.set(tag, [...(map.get(tag) ?? []), index])
  })
  return [...map.entries()].map(([tag, phrases]) => ({ tag, phrases })).sort((a, b) => b.phrases.length - a.phrases.length)
}

/** 기술 목록에 맞는 강의 id. 겹치지 않게 앞에서부터 고른다. */
export function lessonsFor(tags: readonly SkillTag[], limit = 4): string[] {
  const result: string[] = []
  for (const tag of tags) {
    for (const id of SKILL_LESSONS[tag]) {
      if (!result.includes(id)) result.push(id)
      if (result.length >= limit) return result
    }
  }
  return result
}

/** 곡에서 가장 높은 음과 그 음이 처음 나오는 소절 */
export function highestNote(song: Song): { midi: number; phrase: number } | null {
  let best: Note | null = null
  for (const note of song.notes) if (!best || note.midi > best.midi) best = note
  if (!best) return null
  const top: Note = best
  const phrase = song.phrases.findIndex((p) => top.start >= p.start - 1e-3 && top.start < p.end)
  return { midi: top.midi, phrase }
}

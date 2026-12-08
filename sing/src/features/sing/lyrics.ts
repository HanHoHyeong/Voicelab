import type { Note, Phrase, Register } from '../../core/types'
import { noteIndexRange } from './judge'

/** 가사 한 줄을 이루는 조각. 음절이면 noteIndex가 있고, 띄어쓰기면 null이다. */
export interface LyricToken {
  text: string
  /** song.notes에서의 위치 */
  noteIndex: number | null
  /** 이 음절이 불리는 구간(곡 시간). 가사 없는 뒤 노트(끄는 음)까지 포함한다. */
  start: number
  end: number
  register?: Register
  /** 이 음절을 부르고 숨을 쉰다(소절 중간의 숨) */
  breathAfter?: boolean
}

/**
 * 소절의 노트 음절(note.lyric)을 소절 문장(phrase.text)의 띄어쓰기에 맞춰 늘어놓는다.
 * 문장과 음절이 맞지 않으면 띄어쓰기 없이 음절만 이어 붙인다.
 * breaths(곡의 숨 쉬는 시각)가 소절 안에 있으면 숨 바로 앞에 부른 음절에 표시한다.
 */
export function buildLyricLine(phrase: Phrase, notes: Note[], breaths: number[] = []): LyricToken[] {
  const [from, to] = noteIndexRange(notes, phrase.start, phrase.end)
  const syllables: LyricToken[] = []
  for (let i = from; i < to; i++) {
    const note = notes[i]
    const previous = syllables[syllables.length - 1]
    if (note.lyric) {
      if (previous) previous.end = note.start
      syllables.push({
        text: note.lyric,
        noteIndex: i,
        start: note.start,
        end: note.start + note.duration,
        register: note.register,
      })
    } else if (previous) {
      previous.end = note.start + note.duration
    }
  }
  for (const breath of breaths) {
    if (breath <= phrase.start || breath >= phrase.end) continue
    const before = syllables.findLast((syllable) => syllable.start < breath - 1e-6)
    if (before) before.breathAfter = true
  }

  const tokens: LyricToken[] = []
  let position = 0
  for (const syllable of syllables) {
    const spaceStart = position
    while (position < phrase.text.length && /\s/.test(phrase.text[position])) position += 1
    if (!phrase.text.startsWith(syllable.text, position)) return syllables
    if (position > spaceStart && tokens.length > 0) {
      tokens.push({ text: ' ', noteIndex: null, start: syllable.start, end: syllable.start })
    }
    tokens.push(syllable)
    position += syllable.text.length
  }
  return tokens
}

/** time에 보여 줄 소절의 위치: 아직 끝나지 않은 첫 소절. 전부 끝났으면 phrases.length. */
export function phraseIndexAt(phrases: Phrase[], time: number): number {
  for (let i = 0; i < phrases.length; i++) {
    if (time < phrases[i].end) return i
  }
  return phrases.length
}

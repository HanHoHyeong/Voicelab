import type { Chord, Note, Phrase, Register, Section, SectionType, Song, Technique } from '../core/types'

/**
 * 박자 단위로 적은 곡 설계도를 Song(초 단위)으로 바꾼다. 손으로 적는 더미 곡용이다.
 * 실제 곡 데이터(멜로디 MIDI, 가사 타임스탬프)는 이미 초 단위일 테니 이 파일을 거치지 않고 Song으로 바로 만든다.
 */

/** [음높이(MIDI, null이면 쉼표), 길이(박), 가사 음절, 기법] */
export type NoteSpec = [midi: number | null, beats: number, lyric?: string, techniques?: Technique[]]

/** 소절 하나. 노트 길이의 합이 소절 길이보다 짧으면 남는 만큼 쉰다. */
export interface PhraseSpec {
  text: string
  /** 셈여림 0(여리게)~1(세게) */
  dynamics: number
  notes: NoteSpec[]
}

export interface SectionSpec {
  id: string
  label: string
  type: SectionType
  /** 노래하는 구간의 소절들. 없으면 bars 길이의 연주 구간이다. */
  phrases?: PhraseSpec[]
  /** 연주 구간의 길이(마디) */
  bars?: number
  /** 소절 id의 앞부분. 없으면 구간 id를 쓴다. */
  phraseIdPrefix?: string
}

/** 이 음 이상을 해당 발성으로 표기한다(MIDI). */
export interface RegisterThresholds {
  mix: number
  head: number
  falsetto: number
}

export interface SongSpec {
  id: string
  title: string
  artist: string
  bpm: number
  beatsPerBar: number
  /** 소절 하나의 길이(박) */
  phraseBeats: number
  sections: SectionSpec[]
  /** 마디별 코드: [근음 MIDI, 장/단]. 곡의 마디 수만큼 적는다. */
  chordBars: [root: number, quality: 'maj' | 'min'][]
  registers?: RegisterThresholds
}

export const DEFAULT_REGISTERS: RegisterThresholds = { mix: 65, head: 70, falsetto: 73 }
/** 노트 사이 숨 쉴 틈(초) */
const ARTICULATION_GAP = 0.03

/** 음높이로 정하는 발성 구분. 녹음에서 잰 것이 아니라 음 높이 구간이다. */
export function registerFor(midi: number, thresholds: RegisterThresholds): Register {
  if (midi >= thresholds.falsetto) return 'falsetto'
  if (midi >= thresholds.head) return 'head'
  if (midi >= thresholds.mix) return 'mix'
  return 'chest'
}

export function buildSong(spec: SongSpec): Song {
  const beat = 60 / spec.bpm
  const bar = beat * spec.beatsPerBar
  const thresholds = spec.registers ?? DEFAULT_REGISTERS

  const notes: Note[] = []
  const phrases: Phrase[] = []
  const sections: Section[] = []

  let sectionStart = 0
  for (const section of spec.sections) {
    const specs = section.phrases ?? []
    const prefix = section.phraseIdPrefix ?? section.id
    specs.forEach((phrase, index) => {
      const phraseStart = sectionStart + index * spec.phraseBeats * beat
      let cursor = phraseStart
      for (const [midi, beats, lyric, techniques] of phrase.notes) {
        if (midi !== null) {
          notes.push({
            start: cursor,
            duration: beats * beat - ARTICULATION_GAP,
            midi,
            ...(lyric ? { lyric } : {}),
            register: registerFor(midi, thresholds),
            dynamics: phrase.dynamics,
            ...(techniques ? { techniques } : {}),
          })
        }
        cursor += beats * beat
      }
      phrases.push({
        id: `${prefix}-${index + 1}`,
        start: phraseStart,
        end: phraseStart + spec.phraseBeats * beat,
        text: phrase.text,
      })
    })

    const sectionEnd =
      section.phrases ? sectionStart + specs.length * spec.phraseBeats * beat : sectionStart + (section.bars ?? 0) * bar
    sections.push({ id: section.id, label: section.label, type: section.type, start: sectionStart, end: sectionEnd })
    sectionStart = sectionEnd
  }

  const chords: Chord[] = spec.chordBars.map(([root, quality], index) => ({
    start: index * bar,
    duration: bar,
    root,
    quality,
  }))

  return {
    id: spec.id,
    title: spec.title,
    artist: spec.artist,
    bpm: spec.bpm,
    beatsPerBar: spec.beatsPerBar,
    duration: sectionStart,
    notes,
    phrases,
    sections,
    chords,
  }
}

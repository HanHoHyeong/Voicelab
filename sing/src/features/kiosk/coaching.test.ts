import { describe, expect, it } from 'vitest'
import type { Note, Phrase, Song } from '../../core/types'
import { demoSong } from '../../data/demoSong'
import { highestNote, lessonsFor, phraseSkills, songSkills, SKILL_LESSONS } from './coaching'
import { lessonById } from './lessons'

const note = (start: number, duration: number, midi: number, extra: Partial<Note> = {}): Note => ({ ...demoSong.notes[0], register: undefined, techniques: undefined, start, duration, midi, ...extra })

function songWith(notes: Note[], phrases: Phrase[], breaths: number[] = []): Song {
  return { ...demoSong, notes, phrases, breaths }
}

const phrase = (start: number, end: number): Phrase => ({ ...demoSong.phrases[0], id: `p${start}`, start, end })

describe('소절 기술 태그', () => {
  it('가성 표시와 기법을 그대로 태그로 옮긴다', () => {
    const song = songWith([note(0, 0.5, 72, { register: 'falsetto', techniques: ['vibrato'] }), note(0.6, 1.2, 70, { techniques: ['bendUp'] })], [phrase(0, 2)])
    const tags = phraseSkills(song, song.phrases[0])
    expect(tags).toContain('falsetto')
    expect(tags).toContain('vibrato')
    expect(tags).toContain('bend')
    expect(tags).toContain('longTone')
  })

  it('낮은 음에서 높은 음으로 넘어가면 성구 전환, 붙은 큰 도약이면 도약', () => {
    const song = songWith([note(0, 0.3, 60), note(0.35, 0.5, 70)], [phrase(0, 1)])
    const tags = phraseSkills(song, song.phrases[0])
    expect(tags).toContain('passaggio')
    expect(tags).toContain('leap')
    expect(tags).toContain('high')
  })

  it('소절 안에 숨 자리가 있으면 호흡', () => {
    const song = songWith([note(0, 0.3, 62), note(1, 0.3, 62)], [phrase(0, 2)], [0.6])
    expect(phraseSkills(song, song.phrases[0])).toContain('breath')
  })

  it('곡 전체는 많이 나오는 순서', () => {
    const song = songWith([note(0, 1, 62), note(2, 1, 62), note(4, 0.2, 62)], [phrase(0, 1.5), phrase(1.5, 3.5), phrase(3.5, 5)])
    const skills = songSkills(song)
    expect(skills[0].tag).toBe('longTone')
    expect(skills[0].phrases).toEqual([0, 1])
  })
})

describe('강의 연결', () => {
  it('모든 기술 태그가 있는 강의로 이어진다', () => {
    for (const ids of Object.values(SKILL_LESSONS)) for (const id of ids) expect(lessonById(id)).toBeDefined()
  })

  it('겹치지 않게 개수만큼 고른다', () => {
    const ids = lessonsFor(['falsetto', 'high', 'passaggio'], 3)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
  })

  it('최고음과 그 소절', () => {
    const song = songWith([note(0, 0.3, 60), note(2, 0.3, 75)], [phrase(0, 1), phrase(1.5, 3)])
    expect(highestNote(song)).toEqual({ midi: 75, phrase: 1 })
  })
})

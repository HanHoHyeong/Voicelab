import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Song } from '../core/types'
import { SONGS, findSong, selectSong, selectedSong, withRegisters } from './songs'

const EPSILON = 1e-6

function stubStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  })
  return items
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('곡 목록', () => {
  it('곡 id가 겹치지 않는다', () => {
    const ids = SONGS.map((song) => song.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('id로 곡을 찾고, 없는 id는 null이다', () => {
    expect(findSong(SONGS[1].id)).toBe(SONGS[1])
    expect(findSong('없는-곡')).toBeNull()
    expect(findSong(null)).toBeNull()
  })
})

describe('곡 선택', () => {
  it('고른 적이 없으면 첫 곡이다', () => {
    stubStorage()
    expect(selectedSong()).toBe(SONGS[0])
  })

  it('고른 곡을 기억한다', () => {
    stubStorage()
    selectSong(SONGS[2].id)
    expect(selectedSong()).toBe(SONGS[2])
  })

  it('목록에 없는 곡은 고르지 않고, 저장된 id가 목록에서 빠졌으면 첫 곡으로 돌아간다', () => {
    const items = stubStorage()
    selectSong('없는-곡')
    expect(items.size).toBe(0)

    stubStorage({ 'sw2.selectedSong': '지워진-곡' })
    expect(selectedSong()).toBe(SONGS[0])
  })

  it('저장소를 못 쓰는 환경에서도 첫 곡을 돌려준다', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(() => selectSong(SONGS[1].id)).not.toThrow()
    expect(selectedSong()).toBe(SONGS[0])
  })
})

describe.each(SONGS.map((song) => [song.title, song] as const))('곡 데이터: %s', (_title, song) => {
  const bar = (60 / song.bpm) * song.beatsPerBar

  it('구간이 0초부터 곡 끝까지 빈틈없이 이어진다', () => {
    expect(song.sections[0].start).toBe(0)
    song.sections.forEach((section, index) => {
      expect(section.end).toBeGreaterThan(section.start)
      if (index > 0) expect(section.start).toBeCloseTo(song.sections[index - 1].end, 6)
    })
    expect(song.sections.at(-1)!.end).toBeCloseTo(song.duration, 6)
  })

  it('노트가 시작 순서대로 놓이고 서로 겹치지 않는다', () => {
    expect(song.notes.length).toBeGreaterThan(0)
    song.notes.forEach((note, index) => {
      expect(note.duration).toBeGreaterThan(0)
      if (index > 0) {
        const previous = song.notes[index - 1]
        expect(note.start).toBeGreaterThanOrEqual(previous.start + previous.duration - EPSILON)
      }
    })
    const last = song.notes.at(-1)!
    expect(last.start + last.duration).toBeLessThanOrEqual(song.duration + EPSILON)
  })

  it('소절이 겹치지 않고, 소절 문장과 노트 음절이 맞는다', () => {
    const ids = song.phrases.map((phrase) => phrase.id)
    expect(new Set(ids).size).toBe(ids.length)

    let covered = 0
    song.phrases.forEach((phrase, index) => {
      if (index > 0) expect(phrase.start).toBeGreaterThanOrEqual(song.phrases[index - 1].end - EPSILON)
      const inPhrase = song.notes.filter((note) => note.start >= phrase.start - EPSILON && note.start < phrase.end - EPSILON)
      expect(inPhrase.length).toBeGreaterThan(0)
      // 소절의 마지막 음이 다음 소절로 넘어가지 않는다
      const last = inPhrase.at(-1)!
      expect(last.start + last.duration).toBeLessThanOrEqual(phrase.end + EPSILON)
      expect(inPhrase.map((note) => note.lyric ?? '').join('')).toBe(phrase.text.replace(/\s/g, ''))
      covered += inPhrase.length
    })
    // 소절 밖에 떠 있는 노트가 없다
    expect(covered).toBe(song.notes.length)
  })

  // 실제 MR이 있는 곡은 합성 반주를 쓰지 않는다
  it.skipIf(Boolean(song.audio?.backingUrl))('합성 반주용 코드가 곡의 모든 마디에 있다', () => {
    const chords = song.chords ?? []
    expect(chords.length).toBe(Math.round(song.duration / bar))
    chords.forEach((chord, index) => expect(chord.start).toBeCloseTo(index * bar, 6))
  })

  it('마디 시각이 오름차순이고 곡 안에 있다', () => {
    const bars = song.bars ?? []
    bars.forEach((time, index) => {
      expect(time).toBeGreaterThanOrEqual(0)
      expect(time).toBeLessThan(song.duration)
      if (index > 0) expect(time).toBeGreaterThan(bars[index - 1])
    })
  })

  it('숨은 소절 안, 앞 음이 끝나고 다음 음이 시작하기 전에 있다', () => {
    const breaths = song.breaths ?? []
    breaths.forEach((time, index) => {
      if (index > 0) expect(time).toBeGreaterThan(breaths[index - 1])
      expect(song.phrases.some((phrase) => time > phrase.start && time < phrase.end), `숨 ${time}초`).toBe(true)
      const sounding = song.notes.some((note) => note.start < time - EPSILON && time + EPSILON < note.start + note.duration)
      expect(sounding, `숨 ${time}초`).toBe(false)
    })
  })
})

describe('발성 채우기', () => {
  const base: Song = {
    id: 'test',
    title: '시험',
    artist: '시험',
    bpm: 60,
    beatsPerBar: 4,
    duration: 4,
    notes: [
      { start: 0, duration: 1, midi: 60 },
      { start: 1, duration: 1, midi: 72 },
    ],
    phrases: [],
    sections: [],
  }

  it('발성이 하나도 없는 곡은 음높이로 채운다', () => {
    expect(withRegisters(base).notes.every((note) => note.register)).toBe(true)
  })

  it('확실한 곳만 적은 곡은 빈 음을 채우지 않는다', () => {
    const curated: Song = { ...base, notes: [{ ...base.notes[0] }, { ...base.notes[1], register: 'falsetto' }] }
    const result = withRegisters(curated)
    expect(result.notes[0].register).toBeUndefined()
    expect(result.notes[1].register).toBe('falsetto')
  })
})

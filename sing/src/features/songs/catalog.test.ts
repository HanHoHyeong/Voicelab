import { describe, expect, it } from 'vitest'
import type { Song, VocalRange } from '../../core/types'
import { filterSongs, keyFitOf } from './catalog'

function song(id: string, title: string, artist: string, midis: number[] = [60, 64, 67]): Song {
  return {
    id,
    title,
    artist,
    bpm: 120,
    beatsPerBar: 4,
    duration: midis.length,
    notes: midis.map((midi, index) => ({ start: index, duration: 0.9, midi })),
    phrases: [{ id: 'p1', start: 0, end: midis.length, text: '' }],
    sections: [{ id: 's1', label: '1절', type: 'verse', start: 0, end: midis.length }],
  }
}

const SONGS = [song('a', '새벽 산책', '가수 하나'), song('b', 'Noon Run', '가수 둘'), song('c', '한낮의 달리기', 'Runner')]

describe('filterSongs', () => {
  it('검색어가 비어 있으면 전부 돌려준다', () => {
    expect(filterSongs(SONGS, '')).toEqual(SONGS)
    expect(filterSongs(SONGS, '   ')).toEqual(SONGS)
  })

  it('제목과 가수에서 찾는다', () => {
    expect(filterSongs(SONGS, '산책').map((s) => s.id)).toEqual(['a'])
    expect(filterSongs(SONGS, '가수').map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('띄어쓰기와 대소문자를 무시한다', () => {
    expect(filterSongs(SONGS, '새벽산책').map((s) => s.id)).toEqual(['a'])
    expect(filterSongs(SONGS, 'noonrun').map((s) => s.id)).toEqual(['b'])
    expect(filterSongs(SONGS, 'RUN').map((s) => s.id)).toEqual(['b', 'c'])
  })

  it('맞는 곡이 없으면 빈 목록이다', () => {
    expect(filterSongs(SONGS, '없는 곡')).toEqual([])
  })
})

describe('keyFitOf', () => {
  const range: VocalRange = { lowMidi: 48, highMidi: 67, measuredAt: '2026-12-05T00:00:00.000Z' }

  it('원키로 음역에 들어오는 곡은 원키를 추천한다', () => {
    expect(keyFitOf(song('a', '곡', '가수', [55, 60, 64]), range)).toEqual({
      semitones: 0,
      fits: true,
      note: '내 음역에 들어옴',
    })
  })

  it('높은 곡은 낮추는 키를 추천한다', () => {
    const fit = keyFitOf(song('b', '곡', '가수', [64, 69, 72]), range)
    expect(fit.semitones).toBeLessThan(0)
    expect(fit.fits).toBe(true)
  })

  it('어느 키로도 다 들어오지 않으면 넘는 쪽을 알려 준다', () => {
    const fit = keyFitOf(song('c', '곡', '가수', [40, 60, 84]), range)
    expect(fit.fits).toBe(false)
    expect(fit.note).toMatch(/넘음/)
  })
})

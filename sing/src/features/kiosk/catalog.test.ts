import { describe, expect, it } from 'vitest'
import { SONGS } from '../../data/songs'
import { demoSong } from '../../data/demoSong'
import type { Song } from '../../core/types'
import { allSongs, artistGroups, catalog, chartEntries, mainArtist, searchChart, searchKSongs, searchSongs, songNumber, toChosung, type ChartEntry, type KSong } from './catalog'

const fake = (id: string, title: string, artist: string): Song => ({ ...demoSong, id, title, artist })

describe('곡 번호', () => {
  it('다섯 자리이고 같은 id면 늘 같다', () => {
    const number = songNumber('dont-be-happy')
    expect(number).toBeGreaterThanOrEqual(10000)
    expect(number).toBeLessThanOrEqual(99999)
    expect(songNumber('dont-be-happy')).toBe(number)
  })

  it('들어 있는 곡끼리 번호가 겹치지 않는다', () => {
    const numbers = SONGS.map((song) => songNumber(song.id))
    expect(new Set(numbers).size).toBe(numbers.length)
  })
})

describe('곡 찾기', () => {
  const entries = catalog([fake('a', '행복하지 말아요', '엠씨더맥스'), fake('b', '새벽 산책', '연습곡'), fake('c', '한낮 달리기', '연습곡')])

  it('초성으로 찾는다', () => {
    expect(toChosung('행복하지')).toBe('ㅎㅂㅎㅈ')
    expect(searchSongs(entries, 'ㅎㅂㅎㅈ').map((e) => e.song.id)).toEqual(['a'])
  })

  it('띄어쓰기 없이 제목과 가수로 찾는다', () => {
    expect(searchSongs(entries, '행복하지말아요').map((e) => e.song.id)).toEqual(['a'])
    expect(searchSongs(entries, '연습').map((e) => e.song.id).sort()).toEqual(['b', 'c'])
  })

  it('번호 앞자리로 찾고 정확히 맞는 번호를 맨 앞에 둔다', () => {
    const target = entries.find((e) => e.song.id === 'b')!
    const found = searchSongs(entries, String(target.number))
    expect(found[0].song.id).toBe('b')
    expect(searchSongs(entries, String(target.number).slice(0, 1)).some((e) => e.song.id === 'b')).toBe(true)
  })

  it('빈 검색어면 전체를 번호 순으로', () => {
    const all = searchSongs(entries, ' ')
    expect(all.map((e) => e.number)).toEqual([...all.map((e) => e.number)].sort((x, y) => x - y))
  })
})

describe('인기차트', () => {
  it('차트에 있는 로컬 곡은 차트 번호를 쓰고 바로 부를 수 있다', () => {
    const rows = chartEntries()
    for (const row of rows.filter((entry) => entry.songId)) expect(songNumber(row.songId!)).toBe(row.number)
  })

  it('차트에서 번호·초성으로 찾는다', () => {
    const rows: ChartEntry[] = [
      { rank: 1, number: 14260, title: '행복하지 말아요', artist: 'MC THE MAX', songId: null },
      { rank: 2, number: 46009, title: '어디에도', artist: 'MC THE MAX', songId: null },
    ]
    expect(searchChart(rows, '46009').map((row) => row.rank)).toEqual([2])
    expect(searchChart(rows, 'ㅇㄷㅇㄷ').map((row) => row.rank)).toEqual([2])
    expect(searchChart(rows, 'mcthemax')).toHaveLength(2)
  })
})

describe('키오스크 곡 목록', () => {
  it('차트 곡과 준비된 곡을 한 목록으로, 번호는 겹치지 않게', () => {
    const songs = allSongs()
    expect(songs.length).toBeGreaterThanOrEqual(SONGS.length)
    for (const song of SONGS) expect(songs.some((item) => item.songId === song.id)).toBe(true)
    expect(new Set(songs.map((song) => song.number)).size).toBe(songs.length)
  })

  it('제목·가수·번호 칸을 골라 찾는다', () => {
    const songs: KSong[] = [
      { key: '1', number: 14260, title: '행복하지 말아요', artist: 'MC THE MAX', rank: 3, songId: 'x', cover: null },
      { key: '2', number: 15978, title: '남자를 몰라', artist: '버즈', rank: 16, songId: null, cover: null },
    ]
    expect(searchKSongs(songs, '버즈', 'title')).toHaveLength(0)
    expect(searchKSongs(songs, '버즈', 'artist').map((song) => song.number)).toEqual([15978])
    expect(searchKSongs(songs, '142', 'number').map((song) => song.number)).toEqual([14260])
    expect(searchKSongs(songs, 'ㄴㅈㄹ').map((song) => song.number)).toEqual([15978])
  })

  it('가수별로 묶을 때 피처링·괄호는 떼고 곡 많은 가수부터', () => {
    expect(mainArtist('에이치코드(Feat.전상근)')).toBe('에이치코드')
    expect(mainArtist('성시경,박효신')).toBe('성시경')
    const songs: KSong[] = ['버즈', '버즈', '이루'].map((artist, i) => ({ key: String(i), number: i + 1, title: `곡${i}`, artist, rank: i + 1, songId: null, cover: null }))
    expect(artistGroups(songs).map((group) => [group.name, group.songs.length])).toEqual([
      ['버즈', 2],
      ['이루', 1],
    ])
  })
})

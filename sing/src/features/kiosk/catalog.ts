import chart from 'virtual:local-chart'
import covers from 'virtual:local-covers'
import type { Song } from '../../core/types'
import { SONGS } from '../../data/songs'

/**
 * 키오스크 곡 번호와 찾기.
 * 인기차트(src/data/local/_chart.json)에 같은 제목·가수가 있으면 그 번호를 쓰고,
 * 없으면 곡 id에서 늘 같은 다섯 자리(10000~99999)를 만든다.
 */
let numberOfSong: Map<string, number> | null = null

export function songNumber(songId: string): number {
  if (!numberOfSong) {
    numberOfSong = new Map()
    for (const song of SONGS) {
      const hit = chart?.entries.find((entry) => sameSong(entry, song))
      if (hit) numberOfSong.set(song.id, hit.number)
    }
  }
  const fixed = numberOfSong.get(songId)
  if (fixed !== undefined) return fixed
  // FNV-1a 32비트
  let hash = 0x811c9dc5
  for (let index = 0; index < songId.length; index++) {
    hash ^= songId.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return 10000 + (hash % 90000)
}

const CHOSUNG = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
const HANGUL_START = 0xac00
const HANGUL_END = 0xd7a3

/** 글자마다 초성으로 바꾼다. 한글이 아닌 글자는 그대로 둔다. "행복" -> "ㅎㅂ" */
export function toChosung(text: string): string {
  let result = ''
  for (const char of text) {
    const code = char.charCodeAt(0)
    result += code >= HANGUL_START && code <= HANGUL_END ? CHOSUNG[Math.floor((code - HANGUL_START) / 588)] : char
  }
  return result
}

const normalize = (text: string) => text.toLowerCase().replace(/[\s().,!?'"\-_~·]/g, '')
const isChosungOnly = (text: string) => text.length > 0 && [...text].every((char) => CHOSUNG.includes(char))

/** 제목 비교용: 괄호 속 부제(OST 등)와 띄어쓰기, 대소문자를 뺀다 */
const titleKey = (text: string) => normalize(text.replace(/\(.*?\)/g, ''))
function sameSong(a: { title: string; artist: string }, b: { title: string; artist: string }): boolean {
  return titleKey(a.title) === titleKey(b.title) && normalize(a.artist).replace(/\./g, '') === normalize(b.artist).replace(/\./g, '')
}

export interface CatalogEntry {
  number: number
  song: Song
}

export function catalog(songs: readonly Song[]): CatalogEntry[] {
  return songs.map((song) => ({ number: songNumber(song.id), song })).sort((a, b) => a.number - b.number)
}

interface Searchable {
  number: number
  title: string
  artist: string
}

/** 번호(앞자리부터), 제목·가수(띄어쓰기 무시), 초성("ㅎㅂㅎㅈ")으로 찾는다. 번호가 정확히 맞는 것을 맨 앞에 둔다. */
function searchBy<T>(items: readonly T[], query: string, get: (item: T) => Searchable): T[] {
  const raw = query.trim()
  if (!raw) return [...items]
  if (/^\d+$/.test(raw)) {
    return items
      .filter((item) => String(get(item).number).startsWith(raw))
      .sort((a, b) => Number(String(get(b).number) === raw) - Number(String(get(a).number) === raw))
  }
  const key = normalize(raw)
  if (isChosungOnly(key)) {
    return items.filter((item) => normalize(toChosung(get(item).title)).includes(key) || normalize(toChosung(get(item).artist)).includes(key))
  }
  return items.filter((item) => normalize(get(item).title).includes(key) || normalize(get(item).artist).includes(key))
}

export function searchSongs(entries: readonly CatalogEntry[], query: string): CatalogEntry[] {
  return searchBy(entries, query, (entry) => ({ number: entry.number, title: entry.song.title, artist: entry.song.artist }))
}

/** 인기차트 한 줄. songId가 있으면 반주와 가사가 준비된 곡이라 바로 부를 수 있다. */
export interface ChartEntry {
  rank: number
  number: number
  title: string
  artist: string
  songId: string | null
}

export const CHART_SOURCE = chart ? { source: chart.source, fetchedAt: chart.fetchedAt } : null

export function chartEntries(songs: readonly Song[] = SONGS): ChartEntry[] {
  if (!chart) return []
  return chart.entries.map((entry) => ({ ...entry, songId: songs.find((song) => sameSong(entry, song))?.id ?? null }))
}

export function searchChart(entries: readonly ChartEntry[], query: string): ChartEntry[] {
  return searchBy(entries, query, (entry) => entry)
}

/**
 * 키오스크가 보여 주는 곡 하나. 인기차트 곡과 반주가 준비된 곡(로컬 곡)을 한 목록으로 묶는다.
 * songId가 있으면 실제로 부를 수 있는 곡이다(가사·음정·반주가 들어 있다).
 */
export interface KSong {
  /** 곡 번호 문자열. 목록 key와 애창곡 저장에 쓴다 */
  key: string
  number: number
  title: string
  artist: string
  /** 인기차트 순위. 차트에 없으면 null */
  rank: number | null
  songId: string | null
  /** 앨범 커버 주소. 없으면 CoverArt가 그린다 */
  cover: string | null
}

let allCache: KSong[] | null = null

/** 인기차트 순서대로, 차트에 없는 준비된 곡은 뒤에 */
export function allSongs(songs: readonly Song[] = SONGS): KSong[] {
  if (allCache && songs === SONGS) return allCache
  const result: KSong[] = chartEntries(songs).map((entry) => {
    const local = entry.songId ? songs.find((song) => song.id === entry.songId) : undefined
    return {
      key: String(entry.number),
      number: entry.number,
      title: local?.title ?? entry.title,
      artist: entry.artist,
      rank: entry.rank,
      songId: entry.songId,
      cover: local?.coverUrl ?? covers[String(entry.number)] ?? null,
    }
  })
  for (const song of songs) {
    if (result.some((item) => item.songId === song.id)) continue
    const number = songNumber(song.id)
    result.push({ key: String(number), number, title: song.title, artist: song.artist, rank: null, songId: song.id, cover: song.coverUrl ?? covers[String(number)] ?? null })
  }
  if (songs === SONGS) allCache = result
  return result
}

export function songByNumber(number: number | string, songs: readonly KSong[] = allSongs()): KSong | undefined {
  return songs.find((song) => song.number === Number(number))
}

export function kSongOf(songId: string): KSong | undefined {
  return allSongs().find((song) => song.songId === songId)
}

export type SearchField = 'all' | 'title' | 'artist' | 'number'

export function searchKSongs(songs: readonly KSong[], query: string, field: SearchField = 'all'): KSong[] {
  const raw = query.trim()
  if (field === 'number') return raw ? songs.filter((song) => String(song.number).startsWith(raw.replace(/\D/g, ''))) : [...songs]
  if (field === 'all') return searchBy(songs, query, (song) => song)
  const key = normalize(raw)
  if (!key) return [...songs]
  const pick = (song: KSong) => (field === 'title' ? song.title : song.artist)
  return songs.filter((song) => (isChosungOnly(key) ? normalize(toChosung(pick(song))).includes(key) : normalize(pick(song)).includes(key)))
}

/** 가수 이름의 대표 부분: "에이치코드(Feat.전상근)" → "에이치코드", "성시경,박효신" → "성시경" */
export function mainArtist(artist: string): string {
  return artist.split(/[,(]/)[0].trim() || artist
}

export interface ArtistGroup {
  name: string
  songs: KSong[]
}

/** 가수별 묶음. 곡이 많은 가수부터 */
export function artistGroups(songs: readonly KSong[] = allSongs()): ArtistGroup[] {
  const map = new Map<string, KSong[]>()
  for (const song of songs) {
    const name = mainArtist(song.artist)
    const key = normalize(name).replace(/\./g, '')
    const list = map.get(key) ?? []
    list.push(song)
    map.set(key, list)
  }
  return [...map.values()]
    .map((list) => ({ name: mainArtist(list[0].artist), songs: list }))
    .sort((a, b) => b.songs.length - a.songs.length || (a.songs[0].rank ?? 999) - (b.songs[0].rank ?? 999))
}

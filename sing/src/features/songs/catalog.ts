import type { Song, VocalRange } from '../../core/types'
import { recommendKey } from '../range/recommend'

/** 제목이나 가수에 검색어가 들어 있는 곡만 고른다. 띄어쓰기와 대소문자는 무시한다. */
export function filterSongs(songs: readonly Song[], query: string): Song[] {
  const needle = normalize(query)
  if (needle === '') return [...songs]
  return songs.filter((song) => normalize(song.title).includes(needle) || normalize(song.artist).includes(needle))
}

function normalize(text: string): string {
  return text.replace(/\s/g, '').toLowerCase()
}

/** 목록에 보여 줄, 내 음역 기준 곡의 추천 키 */
export interface SongKeyFit {
  /** 추천 키 변경량(반음) */
  semitones: number
  /** 추천 키에서 곡 전체가 내 음역에 들어오는지 */
  fits: boolean
  /** 한 줄 설명 */
  note: string
}

export function keyFitOf(song: Song, range: VocalRange): SongKeyFit {
  const { semitones, overflowLow, overflowHigh } = recommendKey(song, range)
  const over: string[] = []
  if (overflowHigh > 0) over.push(`고음 ${overflowHigh}반음 넘음`)
  if (overflowLow > 0) over.push(`저음 ${overflowLow}반음 넘음`)
  return {
    semitones,
    fits: over.length === 0,
    note: over.length === 0 ? '내 음역에 들어옴' : over.join(', '),
  }
}

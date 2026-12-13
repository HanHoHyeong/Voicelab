import type { VocalRange } from './types'

/**
 * 사용자 데이터 저장소. 지금은 localStorage이고, 서버/DB가 정해지면 이 파일만 바꾼다.
 */

const VOCAL_RANGE_KEY = 'sw2.vocalRange'

export function loadVocalRange(): VocalRange | null {
  try {
    const raw = localStorage.getItem(VOCAL_RANGE_KEY)
    return raw ? (JSON.parse(raw) as VocalRange) : null
  } catch {
    return null
  }
}

export function saveVocalRange(range: VocalRange): void {
  localStorage.setItem(VOCAL_RANGE_KEY, JSON.stringify(range))
}

export function clearVocalRange(): void {
  localStorage.removeItem(VOCAL_RANGE_KEY)
}

const SELECTED_SONG_KEY = 'sw2.selectedSong'

/** 마지막으로 고른 곡의 id. 고른 적이 없으면 null. */
export function loadSelectedSongId(): string | null {
  try {
    return localStorage.getItem(SELECTED_SONG_KEY)
  } catch {
    return null
  }
}

export function saveSelectedSongId(id: string): void {
  try {
    localStorage.setItem(SELECTED_SONG_KEY, id)
  } catch {
    // 저장소를 못 쓰는 환경에서는 이번 방문 동안만 기본 곡을 쓴다
  }
}

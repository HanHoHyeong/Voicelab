import { createContext, useContext } from 'react'
import type { Profile, QueueEntry, RoomState } from './api'
import type { KSong } from './catalog'
import type { LayerId, Layers } from './views'

/** 키오스크 화면(페이지)들. 왼쪽 메뉴 순서 */
export type PageId = 'home' | 'chart' | 'search' | 'artists' | 'favorites' | 'queue' | 'ranking' | 'community' | 'lessons' | 'my' | 'detail'

export interface Nav {
  page: PageId
  /** 가수별 화면에서 고른 가수 */
  artist?: string
  /** 곡 정보 화면의 곡 */
  songId?: string
  /** 곡 검색 화면에 미리 넣어 둘 검색어 */
  query?: string
}

export interface Member {
  token: string
  profile: Profile
}

export interface KioskContextValue {
  room: RoomState
  songs: KSong[]
  nav: Nav
  go: (nav: Nav | PageId) => void
  back: () => void
  member: Member | null
  /** 로그인 창을 연다. 로그인하면 then을 부른다 */
  requireLogin: (then?: (member: Member) => void) => void
  logout: () => void
  favorites: Set<number>
  toggleFavorite: (song: KSong) => void
  notify: (text: string) => void
  /** ▶ 부르기: 반주가 있으면 바로 시작, 없으면 준비 중 안내 */
  play: (song: KSong) => void
  reserve: (song: KSong, priority?: boolean, transpose?: number) => void
  /** 곡 정보: 반주가 있는 곡은 곡 정보 화면, 없으면 준비 중 안내 */
  openSong: (song: KSong) => void
  startQueue: () => void
  cancel: (entry: QueueEntry) => void
  prioritize: (entry: QueueEntry) => void
  openLesson: (id: string, songId?: string | null, phrase?: number | null) => void
  practice: (songId: string, phrase: number) => void
  layers: Layers
  toggleLayer: (id: LayerId) => void
  /** 점수에 남길 이름(로그인 안 했을 때) */
  guest: { nickname: string; region: string }
  setGuest: (guest: { nickname: string; region: string }) => void
}

export const KioskContext = createContext<KioskContextValue | null>(null)

export function useKiosk(): KioskContextValue {
  const value = useContext(KioskContext)
  if (!value) throw new Error('KioskContext 밖에서 썼어요.')
  return value
}

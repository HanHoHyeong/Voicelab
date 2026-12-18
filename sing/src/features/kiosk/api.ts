/**
 * 키오스크 서버(저장소 루트의 kiosk-api.mjs) 호출. 개발 서버는 /api를 node server.mjs(4173)로 넘긴다(vite.config.ts).
 */
export interface QueueEntry {
  id: number
  songId: string
  transpose: number
  rate: number
}

export interface RoomState {
  id: string
  code: string
  mode: 'songs' | 'time'
  songsLeft: number | null
  secondsLeft: number | null
  expired: boolean
  queue: QueueEntry[]
  nowPlaying: (QueueEntry & { startedAt: number }) | null
  control: { transpose: number; rate: number; paused: boolean }
}

export type ControlAction = 'pause' | 'resume' | 'stop' | 'restart' | 'key' | 'tempo' | 'view'

export interface Command {
  action: ControlAction
  value: number | null
}

export interface ScoreRank {
  id: number
  score: number
  rank: number
  total: number
}

export interface ScoreBoard {
  songId: string
  total: number
  average: number | null
  top: { nickname: string; region: string | null; score: number; transpose: number; at: number }[]
}

export interface Tip {
  id: number
  phrase: number | null
  nickname: string
  region: string | null
  body: string
  likes: number
  at: number
}

export interface Profile {
  id: number
  nickname: string
  region: string | null
}

export interface MeInfo {
  profile: Profile
  stats: { plays: number; best: number | null; average: number | null; songs: number; favorites: number }
}

export interface HistoryRow {
  id: number
  songId: string
  score: number
  transpose: number
  at: number
  rank: number
  total: number
}

export interface Favorite {
  number: number
  title: string
  artist: string
  at: number
}

export interface HallRow {
  songId: string
  nickname: string
  region: string | null
  score: number
  at: number
}

export interface RegionRow {
  region: string
  plays: number
  average: number
  best: number
}

export interface FeedTip extends Tip {
  songId: string
}

export interface AdminRoom extends RoomState {
  createdAt: number
}

export interface AdminStats {
  openRooms: number
  playsToday: number
  scoresToday: number
  members: number
  tips: number
}

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, '노래방 서버에 연결하지 못했어요.')
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new ApiError(response.status, data.error ?? '요청이 실패했어요.')
  return data as T
}

const room = (id: string) => `/rooms/${encodeURIComponent(id)}`

export const api = {
  createRoom: (options?: { mode?: 'songs' | 'time'; songs?: number; seconds?: number }) => call<RoomState>('POST', '/rooms', options ?? {}),
  room: (id: string) => call<RoomState>('GET', room(id)),
  roomByCode: (code: string) => call<RoomState>('GET', `/rooms/by-code/${encodeURIComponent(code)}`),
  reserve: (id: string, entry: { songId: string; priority?: boolean; transpose?: number; rate?: number }) => call<RoomState>('POST', `${room(id)}/queue`, entry),
  cancel: (id: string, queueId: number) => call<RoomState>('DELETE', `${room(id)}/queue/${queueId}`),
  prioritize: (id: string, queueId: number) => call<RoomState>('POST', `${room(id)}/queue/${queueId}/priority`),
  startNext: (id: string) => call<RoomState>('POST', `${room(id)}/start-next`),
  finish: (id: string, body: { queueId: number; score?: number; nickname?: string; region?: string; token?: string }) =>
    call<{ state: RoomState; score: ScoreRank | null }>('POST', `${room(id)}/finish`, body),
  addCredit: (id: string, body: { songs?: number; seconds?: number }) => call<RoomState>('POST', `${room(id)}/credit`, body),
  control: (id: string, action: ControlAction, value?: number) => call<{ state: RoomState }>('POST', `${room(id)}/control`, { action, value }),
  scores: (songId: string, limit = 10) => call<ScoreBoard>('GET', `/songs/${encodeURIComponent(songId)}/scores?limit=${limit}`),
  chart: (limit = 10) => call<{ songId: string; plays: number }[]>('GET', `/chart?limit=${limit}`),
  tips: (songId: string, phrase?: number) =>
    call<Tip[]>('GET', `/songs/${encodeURIComponent(songId)}/tips${phrase === undefined ? '' : `?phrase=${phrase}`}`),
  addTip: (songId: string, body: { nickname: string; region?: string; body: string; phrase?: number }) =>
    call<Tip>('POST', `/songs/${encodeURIComponent(songId)}/tips`, body),
  likeTip: (tipId: number) => call<{ id: number; likes: number }>('POST', `/tips/${tipId}/like`),
  regions: () => call<string[]>('GET', '/regions'),
  hallOfFame: (limit = 20) => call<HallRow[]>('GET', `/rankings/hall?limit=${limit}`),
  regionStats: () => call<RegionRow[]>('GET', '/rankings/regions'),
  tipsFeed: (sort: 'new' | 'top' = 'new', limit = 30) => call<FeedTip[]>('GET', `/tips/feed?sort=${sort}&limit=${limit}`),
  login: (body: { nickname: string; pin: string; region?: string }) => call<{ token: string; created: boolean; profile: Profile }>('POST', '/profiles/login', body),
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` })

/** 회원 기능. 토큰은 POST /api/profiles/login에서 받는다 */
export const memberApi = {
  me: (token: string) => call<MeInfo>('GET', '/me', undefined, auth(token)),
  logout: (token: string) => call<{ ok: true }>('POST', '/me/logout', {}, auth(token)),
  history: (token: string, limit = 20) => call<HistoryRow[]>('GET', `/me/history?limit=${limit}`, undefined, auth(token)),
  favorites: (token: string) => call<Favorite[]>('GET', '/me/favorites', undefined, auth(token)),
  addFavorite: (token: string, song: { number: number; title: string; artist: string }) => call<Favorite[]>('POST', '/me/favorites', song, auth(token)),
  removeFavorite: (token: string, number: number) => call<Favorite[]>('DELETE', `/me/favorites/${number}`, undefined, auth(token)),
}

const admin = (pin: string) => ({ 'X-Admin-Pin': pin })

/** 카운터(관리자). PIN은 서버의 KIOSK_ADMIN_PIN(기본 0000) */
export const adminApi = {
  stats: (pin: string) => call<AdminStats>('GET', '/admin/stats', undefined, admin(pin)),
  rooms: (pin: string) => call<AdminRoom[]>('GET', '/admin/rooms', undefined, admin(pin)),
  openRoom: (pin: string, body: { mode: 'songs' | 'time'; songs?: number; seconds?: number }) => call<RoomState>('POST', '/admin/rooms', body, admin(pin)),
  closeRoom: (pin: string, id: string) => call<{ ok: true }>('DELETE', `/admin/rooms/${encodeURIComponent(id)}`, undefined, admin(pin)),
  credit: (pin: string, id: string, body: { songs?: number; seconds?: number }) => call<RoomState>('POST', `/admin/rooms/${encodeURIComponent(id)}/credit`, body, admin(pin)),
  hideTip: (pin: string, id: number) => call<{ ok: true }>('POST', `/admin/tips/${id}/hide`, {}, admin(pin)),
}

/** 방 상태와 리모컨 명령을 받는다. 끊기면 브라우저가 다시 잇는다. 돌려준 함수를 부르면 닫는다. */
export function subscribeRoom(
  id: string,
  handlers: { state: (state: RoomState) => void; command?: (command: Command) => void; closed?: () => void; error?: () => void },
): () => void {
  const source = new EventSource(`/api${room(id)}/events`)
  source.addEventListener('closed', () => handlers.closed?.())
  source.addEventListener('state', (event) => handlers.state(JSON.parse((event as MessageEvent<string>).data) as RoomState))
  source.addEventListener('command', (event) => handlers.command?.(JSON.parse((event as MessageEvent<string>).data) as Command))
  source.onerror = () => handlers.error?.()
  return () => source.close()
}

/** 좋아요는 기기마다 한 번. 이 브라우저에 누른 꿀팁 id를 적어 둔다. */
export function likedTips(): Set<number> {
  try {
    return new Set(JSON.parse(localStorage.getItem('kiosk.liked') ?? '[]') as number[])
  } catch {
    return new Set()
  }
}

export function rememberLike(id: number): void {
  try {
    const set = likedTips()
    set.add(id)
    localStorage.setItem('kiosk.liked', JSON.stringify([...set]))
  } catch {
    // 저장소를 못 쓰면 이번 화면에서만 막는다
  }
}

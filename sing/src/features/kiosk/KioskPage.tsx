import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SONGS } from '../../data/songs'
import '../sing/sing.css'
import { api, ApiError, memberApi, subscribeRoom, type Command, type QueueEntry, type RoomState, type ScoreRank } from './api'
import { allSongs, kSongOf, songByNumber, type KSong } from './catalog'
import { KioskContext, useKiosk as useKioskSafe, type KioskContextValue, type Member, type Nav, type PageId } from './context'
import { CoverArt } from './CoverArt'
import { Backdrop } from './Backdrop'
import { remainingText } from './hooks'
import { lessonById, type Lesson } from './lessons'
import { LessonView, QrCode } from './parts'
import { ArtistsPage } from './pages/ArtistsPage'
import { ChartPage } from './pages/ChartPage'
import { CommunityPage } from './pages/CommunityPage'
import { DetailPage } from './pages/DetailPage'
import { FavoritesPage } from './pages/FavoritesPage'
import { HomePage } from './pages/HomePage'
import { LessonsPage } from './pages/LessonsPage'
import { MyPage } from './pages/MyPage'
import { QueuePage } from './pages/QueuePage'
import { RankingPage } from './pages/RankingPage'
import { SearchPage } from './pages/SearchPage'
import { Expired } from './screens/Expired'
import { Intro } from './screens/Intro'
import { KioskSing } from './screens/KioskSing'
import { ScoreView, type ScoreScreen } from './screens/ScoreView'
import { MenuIcon } from './ui'
import { saveLayers, savedLayers, type LayerId, type Layers } from './views'
import './kiosk.css'

const ROOM_KEY = 'kiosk.roomId'
const GUEST_KEY = 'kiosk.profile'
const MEMBER_KEY = 'kiosk.member'
const INTRO_SECONDS = 7
const REGIONS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']

/** 노래 화면처럼 페이지 위를 덮는 화면 */
type Overlay =
  | { name: 'intro'; entry: QueueEntry; quick?: boolean }
  | { name: 'sing'; entry: QueueEntry | null; songId: string; practice: number | null }
  | ScoreScreen

const NAV: { page: PageId; label: string }[] = [
  { page: 'home', label: '홈' },
  { page: 'chart', label: '인기차트' },
  { page: 'search', label: '곡 검색' },
  { page: 'artists', label: '가수별' },
  { page: 'favorites', label: '애창곡' },
  { page: 'queue', label: '예약 목록' },
  { page: 'ranking', label: '랭킹' },
  { page: 'community', label: '꿀팁 광장' },
  { page: 'lessons', label: '보컬 강의' },
  { page: 'my', label: '내 기록' },
]

const songOf = (id: string) => SONGS.find((song) => song.id === id)

function load<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? { ...fallback, ...(JSON.parse(value) as object) } : fallback
  } catch {
    return fallback
  }
}

function store(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 저장 못 해도 이번 화면에서는 쓴다
  }
}

/** 리모컨 주소. 키오스크를 사내 IP로 열면 같은 와이파이의 폰이 그대로 들어온다. */
function remoteUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}#/remote?code=${code}`
}

export default function KioskPage() {
  const songs = useMemo(() => allSongs(), [])
  const rootRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const [room, setRoom] = useState<RoomState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [history, setHistory] = useState<Nav[]>([{ page: 'home' }])
  const nav = history[history.length - 1]
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [lesson, setLesson] = useState<{ lesson: Lesson; songId: string | null; phrase: number | null } | null>(null)
  const [notReady, setNotReady] = useState<KSong | null>(null)
  const [numberHit, setNumberHit] = useState<KSong | null>(null)
  const [digits, setDigits] = useState('')
  const [login, setLogin] = useState<{ then?: (member: Member) => void } | null>(null)
  const [guest, setGuestState] = useState(() => load(GUEST_KEY, { nickname: '손님', region: '' }))
  const [member, setMember] = useState<Member | null>(() => {
    const saved = load<Partial<Member>>(MEMBER_KEY, {})
    return saved.token && saved.profile ? (saved as Member) : null
  })
  const [favorites, setFavorites] = useState<Set<number>>(new Set())
  const [fullscreen, setFullscreen] = useState(false)
  const [layers, setLayers] = useState<Layers>(savedLayers)
  const [heldEntry, setHeldEntry] = useState<number | null>(null)

  const notify = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600)
  }, [])

  // ---------- 방 ----------
  const openRoom = useCallback(() => {
    const saved = localStorage.getItem(ROOM_KEY)
    const open = saved ? api.room(saved).catch(() => api.createRoom()) : api.createRoom()
    return open.then((state) => {
      localStorage.setItem(ROOM_KEY, state.id)
      setRoom(state)
    })
  }, [])
  useEffect(() => {
    openRoom().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
  }, [openRoom])

  const commandRef = useRef<(command: Command) => void>(() => {})
  const roomId = room?.id ?? null
  useEffect(() => {
    if (!roomId) return
    return subscribeRoom(roomId, {
      state: setRoom,
      command: (command) => commandRef.current(command),
      // 카운터에서 방을 닫으면 새 손님용 방을 연다
      closed: () => {
        localStorage.removeItem(ROOM_KEY)
        setOverlay(null)
        setHistory([{ page: 'home' }])
        notify('이용이 끝났어요. 새 손님 화면으로 바꿀게요.')
        void openRoom()
      },
    })
  }, [roomId, notify, openRoom])

  // 남은 시간은 화면에서 1초씩 줄인다(서버가 10초마다 맞춰 준다)
  useEffect(() => {
    if (room?.mode !== 'time') return
    const timer = window.setInterval(() => {
      setRoom((current) => (current && current.secondsLeft !== null ? { ...current, secondsLeft: Math.max(0, current.secondsLeft - 1) } : current))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [room?.mode])

  // ---------- 회원 ----------
  const memberToken = member?.token ?? null
  useEffect(() => {
    if (!memberToken) return
    let alive = true
    memberApi
      .favorites(memberToken)
      .then((rows) => alive && setFavorites(new Set(rows.map((row) => row.number))))
      .catch((cause: unknown) => {
        if (!alive) return
        if (cause instanceof ApiError && cause.status === 401) {
          store(MEMBER_KEY, null)
          setMember(null)
          setFavorites(new Set())
        }
      })
    return () => {
      alive = false
    }
  }, [memberToken])

  const requireLogin = useCallback((then?: (member: Member) => void) => setLogin({ then }), [])
  const logout = useCallback(() => {
    if (member) void memberApi.logout(member.token).catch(() => {})
    store(MEMBER_KEY, null)
    setMember(null)
    setFavorites(new Set())
    notify('로그아웃했어요')
  }, [member, notify])

  const addFavorite = useCallback(
    (who: Member, song: KSong) => {
      memberApi
        .addFavorite(who.token, { number: song.number, title: song.title, artist: song.artist })
        .then((rows) => {
          setFavorites(new Set(rows.map((row) => row.number)))
          notify(`애창곡에 담았어요: ${song.title}`)
        })
        .catch((cause: unknown) => notify(cause instanceof Error ? cause.message : '담지 못했어요.'))
    },
    [notify],
  )
  const toggleFavorite = useCallback(
    (song: KSong) => {
      if (!member) {
        requireLogin((who) => addFavorite(who, song))
        return
      }
      if (favorites.has(song.number)) {
        memberApi
          .removeFavorite(member.token, song.number)
          .then((rows) => setFavorites(new Set(rows.map((row) => row.number))))
          .catch(() => notify('빼지 못했어요.'))
      } else addFavorite(member, song)
    },
    [member, favorites, requireLogin, addFavorite, notify],
  )

  // ---------- 이동 ----------
  const go = useCallback((target: Nav | PageId) => {
    const next = typeof target === 'string' ? { page: target } : target
    setHistory((current) => (next.page === 'home' ? [next] : [...current.slice(-19), next]))
  }, [])
  // 페이지를 옮기면 맨 위부터 보여 준다
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [nav])
  const back = useCallback(() => setHistory((current) => (current.length > 1 ? current.slice(0, -1) : [{ page: 'home' }])), [])

  // ---------- 예약과 시작 ----------
  const reserve = useCallback(
    async (song: KSong, priority = false, transpose = 0) => {
      const current = room
      if (!current) return
      if (!song.songId) {
        setNotReady(song)
        return
      }
      try {
        setRoom(await api.reserve(current.id, { songId: song.songId, priority, transpose }))
        notify(`${priority ? '우선예약' : '예약'} ${song.number} ${song.title}`)
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : '예약하지 못했어요.')
      }
    },
    [room, notify],
  )

  // ▶ 부르기: 맨 앞에 넣고 3초 소개 뒤 바로 시작한다
  const play = useCallback(
    async (song: KSong) => {
      const current = room
      if (!current) return
      if (!song.songId) {
        setNotReady(song)
        return
      }
      try {
        const state = await api.reserve(current.id, { songId: song.songId, priority: true })
        setRoom(state)
        if (state.nowPlaying) {
          notify('지금 곡이 끝나면 바로 시작해요(우선예약)')
          return
        }
        const entry = state.queue[0]
        if (entry) setOverlay({ name: 'intro', entry, quick: true })
      } catch (cause) {
        notify(cause instanceof Error ? cause.message : '시작하지 못했어요.')
      }
    },
    [room, notify],
  )

  const openSong = useCallback((song: KSong) => (song.songId ? go({ page: 'detail', songId: song.songId }) : setNotReady(song)), [go])

  const startEntry = useCallback(
    async (entry: QueueEntry) => {
      const current = room
      if (!current) return
      if (current.nowPlaying?.id === entry.id) {
        setOverlay({ name: 'sing', entry: current.nowPlaying, songId: current.nowPlaying.songId, practice: null })
        return
      }
      try {
        const state = await api.startNext(current.id)
        setRoom(state)
        const playing = state.nowPlaying ?? entry
        setOverlay({ name: 'sing', entry: playing, songId: playing.songId, practice: null })
      } catch (cause) {
        notify(cause instanceof ApiError ? cause.message : '곡을 시작하지 못했어요.')
        setOverlay(null)
      }
    },
    [room, notify],
  )

  const startQueue = useCallback(() => {
    const first = room?.queue[0]
    if (first) {
      setHeldEntry(null)
      setOverlay({ name: 'intro', entry: first })
    }
  }, [room])

  const cancel = useCallback(async (entry: QueueEntry) => {
    const current = room
    if (current) setRoom(await api.cancel(current.id, entry.id))
  }, [room])
  const prioritize = useCallback(async (entry: QueueEntry) => {
    const current = room
    if (current) setRoom(await api.prioritize(current.id, entry.id))
  }, [room])

  // 아무것도 부르지 않는데 예약이 있으면 노래방처럼 곧 다음 곡 소개로 넘어간다
  const nextEntry = room && !room.nowPlaying && !room.expired ? (room.queue[0] ?? null) : null
  const busy = overlay !== null || lesson !== null || login !== null || notReady !== null || numberHit !== null
  useEffect(() => {
    if (busy || !nextEntry || heldEntry === nextEntry.id) return
    const ready = Boolean(songOf(nextEntry.songId))
    const timer = window.setTimeout(() => {
      if (ready) {
        setOverlay({ name: 'intro', entry: nextEntry })
        return
      }
      // 반주가 없는 곡이 예약돼 있으면(다른 기기에서 넣은 경우) 빼고 알린다
      void cancel(nextEntry)
      notify('반주가 준비되지 않은 곡이라 예약에서 뺐어요.')
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [busy, nextEntry, heldEntry, cancel, notify])

  // 방이 '부르는 중'인데 화면이 비어 있으면(새로고침 등) 노래 화면으로 잇는다
  const nowPlaying = room?.nowPlaying ?? null
  useEffect(() => {
    if (overlay || !nowPlaying || !songOf(nowPlaying.songId)) return
    const timer = window.setTimeout(() => setOverlay({ name: 'sing', entry: nowPlaying, songId: nowPlaying.songId, practice: null }), 600)
    return () => window.clearTimeout(timer)
  }, [overlay, nowPlaying])

  const finishSong = useCallback(
    async (result: { songId: string; entry: QueueEntry | null; score: number | null; phrases: (number | null)[]; stopped: boolean }) => {
      let rank: ScoreRank | null = null
      const current = room
      if (current && result.entry) {
        try {
          const done = await api.finish(current.id, {
            queueId: result.entry.id,
            score: result.stopped ? undefined : (result.score ?? undefined),
            nickname: guest.nickname,
            region: guest.region || undefined,
            token: member?.token,
          })
          setRoom(done.state)
          rank = done.score
        } catch {
          // 이미 리모컨으로 끝낸 곡이면 결과만 보여 준다
        }
      }
      setOverlay(result.stopped ? null : { name: 'score', songId: result.songId, score: result.score, rank, phrases: result.phrases })
    },
    [room, guest, member],
  )

  const practice = useCallback((songId: string, phrase: number) => {
    setLesson(null)
    setOverlay({ name: 'sing', entry: null, songId, practice: phrase })
  }, [])

  const openLesson = useCallback((id: string, songId: string | null = null, phrase: number | null = null) => {
    const found = lessonById(id)
    if (found) setLesson({ lesson: found, songId, phrase })
  }, [])

  const toggleLayer = useCallback((id: LayerId) => {
    setLayers((current) => {
      const next = { ...current, [id]: !current[id] }
      saveLayers(next)
      return next
    })
  }, [])

  const setGuest = useCallback((next: { nickname: string; region: string }) => {
    setGuestState(next)
    store(GUEST_KEY, next)
  }, [])

  // ---------- 곡 번호(노래방 리모컨처럼 숫자 다섯 자리) ----------
  useEffect(() => {
    if (overlay || busy) return
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
      if (/^\d$/.test(event.key)) {
        setDigits((current) => {
          const next = (current.length >= 5 ? '' : current) + event.key
          if (next.length === 5) {
            const hit = songByNumber(next, songs)
            if (hit) setNumberHit(hit)
            else notify(`${next}번 곡이 없어요`)
          }
          return next
        })
      } else if (event.key === 'Backspace') setDigits((current) => current.slice(0, -1))
      else if (event.key === 'Escape') setDigits('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [overlay, busy, songs, notify])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void rootRef.current?.requestFullscreen().catch(() => {})
  }, [])

  const context = useMemo<KioskContextValue | null>(
    () =>
      room && {
        room,
        songs,
        nav,
        go,
        back,
        member,
        requireLogin,
        logout,
        favorites,
        toggleFavorite,
        notify,
        play,
        reserve,
        openSong,
        startQueue,
        cancel,
        prioritize,
        openLesson,
        practice,
        layers,
        toggleLayer,
        guest,
        setGuest,
      },
    [room, songs, nav, go, back, member, requireLogin, logout, favorites, toggleFavorite, notify, play, reserve, openSong, startQueue, cancel, prioritize, openLesson, practice, layers, toggleLayer, guest, setGuest],
  )

  if (error) {
    return (
      <div className="kq kq-center" data-theme="dark">
        <h1>노래방 서버에 연결하지 못했어요</h1>
        <p className="kq-muted">저장소 루트에서 kiosk-start.bat(또는 node server.mjs)으로 서버를 켠 뒤 다시 여세요. ({error})</p>
      </div>
    )
  }
  if (!room || !context) return <div className="kq kq-center">노래방을 여는 중…</div>

  const detailSong = nav.page === 'detail' && nav.songId ? songOf(nav.songId) : undefined
  const queueFirst = room.queue[0] ? kSongOf(room.queue[0].songId) : undefined

  return (
    <KioskContext.Provider value={context}>
      <div className="kq" data-theme="dark" ref={rootRef}>
        {overlay?.name === 'sing' ? (
          <KioskSing
            key={`${overlay.songId}-${overlay.entry?.id ?? 'p'}-${overlay.practice}`}
            song={songOf(overlay.songId)!}
            entry={overlay.entry}
            practice={overlay.practice}
            room={room}
            commandRef={commandRef}
            fullscreen={fullscreen}
            onToggleFullscreen={toggleFullscreen}
            layers={layers}
            onToggleLayer={toggleLayer}
            onDone={(result) => {
              if (overlay.practice !== null) {
                setOverlay(null)
                go({ page: 'detail', songId: overlay.songId })
              } else void finishSong({ songId: overlay.songId, entry: overlay.entry, ...result })
            }}
          />
        ) : (
          <div className="kq-shell">
            <Backdrop songId={overlay?.name === 'intro' ? overlay.entry.songId : overlay?.name === 'score' ? overlay.songId : detailSong?.id ?? null} dim={overlay ? 0.45 : 0.62} />
            <TopBar room={room} digits={digits} member={member} onLogin={() => requireLogin()} onMy={() => go('my')} onHome={() => go('home')} />
            {overlay?.name === 'intro' ? (
              <main className="kq-shell__full">
                <Intro
                  key={overlay.entry.id}
                  entry={overlay.entry}
                  seconds={overlay.quick ? 3 : INTRO_SECONDS}
                  layers={layers}
                  onToggleLayer={toggleLayer}
                  onStart={() => void startEntry(overlay.entry)}
                  onHold={() => {
                    setHeldEntry(overlay.entry.id)
                    setOverlay(null)
                  }}
                  onLesson={(id) => openLesson(id, overlay.entry.songId)}
                />
              </main>
            ) : overlay?.name === 'score' ? (
              <main className="kq-shell__full">
                <ScoreView
                  key={`${overlay.songId}-${overlay.rank?.id ?? 'x'}`}
                  screen={overlay}
                  profile={member ? member.profile : guest}
                  hasNext={room.queue.length > 0 && !room.expired}
                  onClose={() => setOverlay(null)}
                  onPractice={(phrase) => practice(overlay.songId, phrase)}
                  onLesson={(id, phrase) => openLesson(id, overlay.songId, phrase)}
                />
              </main>
            ) : (
              <>
                <SideNav room={room} page={nav.page} onGo={go} />
                <main className="kq-shell__main" ref={mainRef}>
                  {nav.page !== 'home' && nav.page !== 'detail' && (
                    <button type="button" className="kq-back" onClick={back}>
                      ← 뒤로
                    </button>
                  )}
                  {nav.page === 'home' && <HomePage />}
                  {nav.page === 'chart' && <ChartPage />}
                  {nav.page === 'search' && <SearchPage key={nav.query ?? ''} />}
                  {nav.page === 'artists' && <ArtistsPage />}
                  {nav.page === 'favorites' && <FavoritesPage />}
                  {nav.page === 'queue' && <QueuePage />}
                  {nav.page === 'ranking' && <RankingPage />}
                  {nav.page === 'community' && <CommunityPage />}
                  {nav.page === 'lessons' && <LessonsPage />}
                  {nav.page === 'my' && <MyPage />}
                  {nav.page === 'detail' && detailSong && <DetailPage key={detailSong.id} song={detailSong} />}
                </main>
                <QueueBar room={room} first={queueFirst} onStart={startQueue} onOpen={() => go('queue')} />
              </>
            )}
            {room.expired && !room.nowPlaying && !overlay && (
              <Expired
                room={room}
                onAdd={async (body) => {
                  setRoom(await api.addCredit(room.id, body))
                }}
              />
            )}
          </div>
        )}

        {lesson && (
          <LessonView
            lesson={lesson.lesson}
            onClose={() => setLesson(null)}
            onPractice={lesson.songId !== null && lesson.phrase !== null ? () => practice(lesson.songId!, lesson.phrase!) : undefined}
            practiceLabel={lesson.phrase !== null ? `소절 ${lesson.phrase + 1} 집중연습` : undefined}
          />
        )}
        {notReady && <NotReadyDialog song={notReady} onClose={() => setNotReady(null)} />}
        {numberHit && (
          <NumberDialog
            song={numberHit}
            onClose={() => {
              setNumberHit(null)
              setDigits('')
            }}
          />
        )}
        {login && (
          <LoginDialog
            onClose={() => setLogin(null)}
            onDone={(next, created) => {
              store(MEMBER_KEY, next)
              setMember(next)
              setGuest({ nickname: next.profile.nickname, region: next.profile.region ?? '' })
              notify(created ? `${next.profile.nickname} 님, 회원이 됐어요` : `${next.profile.nickname} 님, 반가워요`)
              const then = login.then
              setLogin(null)
              then?.(next)
            }}
          />
        )}
        {toast && (
          <div className="kq-toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </KioskContext.Provider>
  )
}

function TopBar({ room, digits, member, onLogin, onMy, onHome }: { room: RoomState; digits: string; member: Member | null; onLogin: () => void; onMy: () => void; onHome: () => void }) {
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  const low = room.mode === 'songs' ? (room.songsLeft ?? 0) <= 1 : (room.secondsLeft ?? 0) <= 180
  return (
    <header className="kq-top">
      <button type="button" className="kq-top__brand" onClick={onHome}>
        <span className="kq-top__logo" aria-hidden="true">
          ♪
        </span>
        VOICE LAB <small>노래방</small>
      </button>
      <span className="kq-top__room">ROOM {room.code}</span>
      <span className="kq-lcd" aria-label={digits ? `입력한 곡 번호 ${digits}` : '숫자 키로 곡 번호 입력'}>
        <small>곡 번호</small>
        {Array.from({ length: 5 }, (_, i) => (
          <i key={i} data-on={digits[i] ? true : undefined}>
            {digits[i] ?? '_'}
          </i>
        ))}
      </span>
      <span className="kq-top__spacer" />
      <span className="kq-top__stat">
        예약 <b>{String(room.queue.length).padStart(3, '0')}</b>곡
      </span>
      <span className={low ? 'kq-top__stat kq-top__left is-low' : 'kq-top__stat kq-top__left'}>
        {room.mode === 'songs' ? '남은 곡' : '남은 시간'} <b>{remainingText(room)}</b>
      </span>
      {member ? (
        <button type="button" className="kq-top__member" onClick={onMy}>
          <span aria-hidden="true">●</span> {member.profile.nickname}
        </button>
      ) : (
        <button type="button" className="kq-top__member kq-top__member--guest" onClick={onLogin}>
          로그인
        </button>
      )}
      <span className="kq-top__clock">{clock.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
    </header>
  )
}

function SideNav({ room, page, onGo }: { room: RoomState; page: PageId; onGo: (page: PageId) => void }) {
  return (
    <nav className="kq-side2" aria-label="메뉴">
      <ul>
        {NAV.map((item) => (
          <li key={item.page}>
            <button type="button" aria-current={page === item.page || (page === 'detail' && item.page === 'home') ? 'page' : undefined} onClick={() => onGo(item.page)}>
              <MenuIcon page={item.page} />
              <span>{item.label}</span>
              {item.page === 'queue' && room.queue.length > 0 && <em>{room.queue.length}</em>}
            </button>
          </li>
        ))}
      </ul>
      <div className="kq-side2__qr">
        <QrCode text={remoteUrl(room.code)} size={96} />
        <p>
          폰 리모컨
          <b>{room.code}</b>
        </p>
      </div>
    </nav>
  )
}

function QueueBar({ room, first, onStart, onOpen }: { room: RoomState; first: KSong | undefined; onStart: () => void; onOpen: () => void }) {
  const rest = room.queue.slice(1, 4).map((entry) => kSongOf(entry.songId))
  return (
    <footer className="kq-queuebar" aria-label="예약">
      <button type="button" className="kq-queuebar__label" onClick={onOpen}>
        예약 <b>{room.queue.length}</b>
      </button>
      {first ? (
        <div className="kq-queuebar__list">
          <span className="kq-queuebar__first">
            <CoverArt song={first} showText={false} className="kq-queuebar__art" />
            <span className="kq-queuebar__num">{first.number}</span>
            <b>{first.title}</b>
          </span>
          {rest.map((song, i) => song && (
            <span key={`${song.key}-${i}`} className="kq-queuebar__next">
              {i + 2}. {song.title}
            </span>
          ))}
        </div>
      ) : (
        <p className="kq-queuebar__empty">숫자 키로 곡 번호를 누르거나 ▶ 부르기를 눌러 시작하세요</p>
      )}
      {first && !room.nowPlaying && (
        <button type="button" className="kq-btn kq-btn--primary" onClick={onStart}>
          ▶ 예약곡 시작
        </button>
      )}
    </footer>
  )
}

function NotReadyDialog({ song, onClose }: { song: KSong; onClose: () => void }) {
  const { play, toggleFavorite, favorites } = useKioskSafe()
  const ready = useMemo(() => allSongs().filter((item) => item.songId), [])
  return (
    <div className="kq-modal" role="dialog" aria-modal="true" aria-label="반주 준비 중" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="kq-modal__body kq-notready">
        <CoverArt song={song} className="kq-notready__art" />
        <div>
          <p className="kq-pill kq-pill--num">{song.number}</p>
          <h2>{song.title}</h2>
          <p className="kq-muted">{song.artist}</p>
          <p className="kq-notready__msg">
            이 곡은 아직 <b>반주와 코칭 자료를 준비하는 중</b>이에요. 시연판에서는 코칭이 다 들어간 곡만 부를 수 있어요.
          </p>
          <div className="kq-row">
            {ready.slice(0, 1).map((item) => (
              <button
                key={item.key}
                type="button"
                className="kq-btn kq-btn--primary"
                onClick={() => {
                  onClose()
                  play(item)
                }}
              >
                ▶ {item.title} 부르기
              </button>
            ))}
            <button type="button" className="kq-btn" onClick={() => toggleFavorite(song)}>
              {favorites.has(song.number) ? '♥ 애창곡에 있어요' : '♡ 애창곡에 담기'}
            </button>
            <button type="button" className="kq-btn" onClick={onClose}>
              닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function NumberDialog({ song, onClose }: { song: KSong; onClose: () => void }) {
  const { play, reserve } = useKioskSafe()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        reserve(song)
        onClose()
      } else if (event.key.toLowerCase() === 'p') {
        reserve(song, true)
        onClose()
      } else if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [song, reserve, onClose])
  return (
    <div className="kq-modal" role="dialog" aria-modal="true" aria-label="곡 번호 선택" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="kq-modal__body kq-numberhit">
        <CoverArt song={song} className="kq-numberhit__art" />
        <div>
          <p className="kq-numberhit__num">{song.number}</p>
          <h2>{song.title}</h2>
          <p className="kq-muted">{song.artist}</p>
          <div className="kq-row">
            <button
              type="button"
              className="kq-btn kq-btn--primary kq-btn--big"
              onClick={() => {
                onClose()
                play(song)
              }}
            >
              ▶ 바로 부르기
            </button>
            <button
              type="button"
              className="kq-btn"
              onClick={() => {
                reserve(song)
                onClose()
              }}
            >
              예약 (Enter)
            </button>
            <button
              type="button"
              className="kq-btn"
              onClick={() => {
                reserve(song, true)
                onClose()
              }}
            >
              우선예약 (P)
            </button>
            <button type="button" className="kq-btn" onClick={onClose}>
              취소
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function LoginDialog({ onClose, onDone }: { onClose: () => void; onDone: (member: Member, created: boolean) => void }) {
  const [nickname, setNickname] = useState('')
  const [pin, setPin] = useState('')
  const [region, setRegion] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = () => {
    setBusy(true)
    setError(null)
    api
      .login({ nickname, pin, region: region || undefined })
      .then((result) => onDone({ token: result.token, profile: result.profile }, result.created))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '들어가지 못했어요.'))
      .finally(() => setBusy(false))
  }
  return (
    <div className="kq-modal" role="dialog" aria-modal="true" aria-label="로그인" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <form
        className="kq-modal__body kq-login"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h2>로그인 · 회원 만들기</h2>
        <p className="kq-muted">처음 쓰는 닉네임이면 바로 회원이 돼요. 애창곡과 점수 기록이 어느 매장에서나 이어져요.</p>
        <label>
          닉네임
          <input value={nickname} maxLength={12} onChange={(event) => setNickname(event.target.value)} autoFocus placeholder="12자까지" />
        </label>
        <label>
          PIN (숫자 4자리)
          <input value={pin} inputMode="numeric" type="password" maxLength={4} onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))} placeholder="••••" />
        </label>
        <label>
          지역 (지역 대항전에 쓰여요)
          <select value={region} onChange={(event) => setRegion(event.target.value)}>
            <option value="">밝히지 않음</option>
            {REGIONS.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        {error && <p className="kq-error">{error}</p>}
        <div className="kq-row">
          <button type="submit" className="kq-btn kq-btn--primary kq-btn--big" disabled={busy || nickname.trim() === '' || pin.length !== 4}>
            들어가기
          </button>
          <button type="button" className="kq-btn" onClick={onClose}>
            닫기
          </button>
        </div>
      </form>
    </div>
  )
}

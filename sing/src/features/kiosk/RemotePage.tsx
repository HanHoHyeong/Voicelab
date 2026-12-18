import { useCallback, useEffect, useMemo, useState } from 'react'
import { SONGS } from '../../data/songs'
import { formatTranspose } from '../sing/viewModes'
import { api, subscribeRoom, type ControlAction, type RoomState } from './api'
import { allSongs, searchKSongs, songNumber } from './catalog'
import { remainingText, useTips } from './hooks'
import { KeyBadge, TipList } from './parts'
import { LAYERS } from './views'
import './kiosk.css'

type Tab = 'reserve' | 'queue' | 'control' | 'tips' | 'credit'

const TABS: { id: Tab; label: string }[] = [
  { id: 'reserve', label: '예약' },
  { id: 'queue', label: '예약 목록' },
  { id: 'control', label: '조작' },
  { id: 'tips', label: '꿀팁' },
  { id: 'credit', label: '추가' },
]

const REGIONS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
const songOf = (id: string) => SONGS.find((song) => song.id === id)

function codeFromHash(): string {
  return new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('code') ?? ''
}

/** 휴대폰 리모컨. 키오스크 QR로 들어오거나 방 번호 네 자리를 넣는다. */
export default function RemotePage() {
  const [code, setCode] = useState(codeFromHash)
  const [room, setRoom] = useState<RoomState | null>(null)
  const [error, setError] = useState<string | null>(null)

  const join = useCallback((value: string) => {
    setError(null)
    api
      .roomByCode(value)
      .then(setRoom)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '방을 찾지 못했어요.'))
  }, [])

  // QR로 들어오면 주소의 방 번호로 바로 잇는다
  useEffect(() => {
    const fromQr = codeFromHash()
    if (!/^\d{4}$/.test(fromQr)) return
    let alive = true
    api
      .roomByCode(fromQr)
      .then((state) => alive && setRoom(state))
      .catch((cause: unknown) => alive && setError(cause instanceof Error ? cause.message : '방을 찾지 못했어요.'))
    return () => {
      alive = false
    }
  }, [])

  const roomId = room?.id ?? null
  useEffect(() => {
    if (!roomId) return
    return subscribeRoom(roomId, { state: setRoom })
  }, [roomId])

  if (!room) {
    return (
      <div className="kr" data-theme="dark">
        <main className="kr-join">
          <h1>노래방 리모컨</h1>
          <p className="kq-muted">노래방 화면 오른쪽 위의 방 번호를 넣으세요.</p>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              join(code)
            }}
          >
            <input
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
              aria-label="방 번호"
              placeholder="0000"
              autoFocus
            />
            <button type="submit" className="kq-btn kq-btn--primary" disabled={code.length !== 4}>
              연결
            </button>
          </form>
          {error && <p className="kr-error">{error}</p>}
        </main>
      </div>
    )
  }
  return <Remote room={room} onRoom={setRoom} />
}

function Remote({ room, onRoom }: { room: RoomState; onRoom: (state: RoomState) => void }) {
  const [tab, setTab] = useState<Tab>('reserve')
  const [message, setMessage] = useState<string | null>(null)
  const say = useCallback((text: string) => {
    setMessage(text)
    window.setTimeout(() => setMessage((current) => (current === text ? null : current)), 2200)
  }, [])
  const run = useCallback(
    async (job: () => Promise<RoomState | { state: RoomState }>, done?: string) => {
      try {
        const result = await job()
        onRoom('state' in result ? result.state : result)
        if (done) say(done)
      } catch (cause) {
        say(cause instanceof Error ? cause.message : '요청이 실패했어요.')
      }
    },
    [onRoom, say],
  )
  const playing = room.nowPlaying ? songOf(room.nowPlaying.songId) : undefined

  return (
    <div className="kr" data-theme="dark">
      <header className="kr-top">
        <span>방 {room.code}</span>
        <span className="kq-muted">
          남은 {remainingText(room)} · 예약 {room.queue.length}
        </span>
      </header>
      {playing && (
        <p className="kr-now">
          부르는 중 <b>{playing.title}</b>
        </p>
      )}
      <main className="kr-body">
        {tab === 'reserve' && <ReserveTab onReserve={(songId, priority) => run(() => api.reserve(room.id, { songId, priority }), priority ? '우선예약했어요' : '예약했어요')} />}
        {tab === 'queue' && (
          <ol className="kq-qlist kr-queue">
            {room.queue.length === 0 && <p className="kq-empty">예약한 곡이 없어요.</p>}
            {room.queue.map((entry, index) => {
              const song = songOf(entry.songId)
              return (
                <li key={entry.id}>
                  <span className="kq-qlist__no">{index + 1}</span>
                  <span className="kq-qlist__title">
                    <b>{song?.title ?? entry.songId}</b>
                    <small>
                      {songNumber(entry.songId)} <KeyBadge transpose={entry.transpose} rate={entry.rate} />
                    </small>
                  </span>
                  <span className="kq-qlist__act">
                    {index > 0 && (
                      <button type="button" onClick={() => run(() => api.prioritize(room.id, entry.id))}>
                        우선
                      </button>
                    )}
                    <button type="button" onClick={() => run(() => api.cancel(room.id, entry.id), '취소했어요')}>
                      취소
                    </button>
                  </span>
                </li>
              )
            })}
          </ol>
        )}
        {tab === 'control' && <ControlTab room={room} onControl={(action, value) => run(() => api.control(room.id, action, value))} />}
        {tab === 'tips' && <TipsTab room={room} say={say} />}
        {tab === 'credit' && (
          <section className="kr-credit">
            <p className="kq-muted">시연용 카운터 기능이에요. 실제 매장에서는 카운터 POS가 넣어요.</p>
            {room.mode === 'songs' ? (
              <div className="kr-grid">
                {[1, 3, 5].map((n) => (
                  <button key={n} type="button" className="kq-btn" onClick={() => run(() => api.addCredit(room.id, { songs: n }), `${n}곡 넣었어요`)}>
                    {n}곡 추가
                  </button>
                ))}
              </div>
            ) : (
              <div className="kr-grid">
                {[10, 30].map((m) => (
                  <button key={m} type="button" className="kq-btn" onClick={() => run(() => api.addCredit(room.id, { seconds: m * 60 }), `${m}분 넣었어요`)}>
                    {m}분 추가
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
      {message && (
        <div className="kq-toast" role="status">
          {message}
        </div>
      )}
      <nav className="kr-tabs" aria-label="리모컨 메뉴">
        {TABS.map((item) => (
          <button key={item.id} type="button" aria-current={tab === item.id ? 'page' : undefined} onClick={() => setTab(item.id)}>
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  )
}

function ReserveTab({ onReserve }: { onReserve: (songId: string, priority: boolean) => void }) {
  const all = useMemo(() => allSongs(), [])
  const [query, setQuery] = useState('')
  const results = useMemo(() => (query ? searchKSongs(all, query) : all).slice(0, 40), [all, query])
  return (
    <section>
      <input
        className="kr-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="번호, 제목, 가수, 초성"
        aria-label="곡 찾기"
      />
      <ul className="kr-songs">
        {results.map((song) => (
          <li key={song.key} data-ready={song.songId ? true : undefined}>
            <span className="kq-qlist__num">{song.number}</span>
            <span className="kq-qlist__title">
              <b>{song.title}</b>
              <small>
                {song.rank ? `${song.rank}위 · ` : ''}
                {song.artist}
              </small>
            </span>
            {song.songId ? (
              <span className="kq-qlist__act">
                <button type="button" onClick={() => onReserve(song.songId!, false)}>
                  예약
                </button>
                <button type="button" onClick={() => onReserve(song.songId!, true)}>
                  우선
                </button>
              </span>
            ) : (
              <span className="kq-muted kq-small">준비 중</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function ControlTab({ room, onControl }: { room: RoomState; onControl: (action: ControlAction, value?: number) => void }) {
  const { transpose, rate, paused } = room.control
  const disabled = !room.nowPlaying
  return (
    <section className="kr-control">
      {disabled && <p className="kq-muted">곡이 시작되면 조작할 수 있어요.</p>}
      <div className="kr-grid kr-grid--2">
        <button type="button" className="kq-btn kq-btn--primary" disabled={disabled} onClick={() => onControl(paused ? 'resume' : 'pause')}>
          {paused ? '계속' : '일시정지'}
        </button>
        <button type="button" className="kq-btn" disabled={disabled} onClick={() => onControl('restart')}>
          처음부터
        </button>
      </div>
      <div>
        <h2 className="kq-h">화면에 띄울 것 (누를 때마다 켜고 꺼요)</h2>
        <div className="kr-grid kr-grid--2">
          {LAYERS.map((layer, index) => (
            <button key={layer.id} type="button" className="kq-btn" disabled={disabled} onClick={() => onControl('view', index)}>
              {layer.label} 켜기/끄기
            </button>
          ))}
        </div>
      </div>
      <div className="kq-stepper">
        <span>키</span>
        <button type="button" disabled={disabled || transpose <= -6} onClick={() => onControl('key', transpose - 1)} aria-label="키 내리기">
          −
        </button>
        <b>{formatTranspose(transpose)}</b>
        <button type="button" disabled={disabled || transpose >= 6} onClick={() => onControl('key', transpose + 1)} aria-label="키 올리기">
          +
        </button>
      </div>
      <div className="kq-stepper">
        <span>템포</span>
        <button type="button" disabled={disabled || rate <= 0.7} onClick={() => onControl('tempo', Math.round((rate - 0.05) * 100) / 100)} aria-label="느리게">
          −
        </button>
        <b>{Math.round(rate * 100)}%</b>
        <button type="button" disabled={disabled || rate >= 1.3} onClick={() => onControl('tempo', Math.round((rate + 0.05) * 100) / 100)} aria-label="빠르게">
          +
        </button>
      </div>
      <button type="button" className="kq-btn kr-stop" disabled={disabled} onClick={() => onControl('stop')}>
        취소(곡 끄기)
      </button>
    </section>
  )
}

function TipsTab({ room, say }: { room: RoomState; say: (text: string) => void }) {
  const defaultSong = room.nowPlaying?.songId ?? room.queue[0]?.songId ?? SONGS[0]?.id ?? ''
  const [songId, setSongId] = useState(defaultSong)
  const [refresh, setRefresh] = useState(0)
  const [tips, setTips] = useTips(songId, refresh)
  const [nickname, setNickname] = useState('손님')
  const [region, setRegion] = useState('')
  const [phrase, setPhrase] = useState('')
  const [body, setBody] = useState('')
  const song = songOf(songId)
  const submit = () => {
    api
      .addTip(songId, { nickname, region: region || undefined, body, phrase: phrase === '' ? undefined : Number(phrase) })
      .then(() => {
        setBody('')
        setRefresh((n) => n + 1)
        say('꿀팁을 올렸어요')
      })
      .catch((cause: unknown) => say(cause instanceof Error ? cause.message : '올리지 못했어요.'))
  }
  return (
    <section className="kr-tips">
      <select value={songId} onChange={(event) => setSongId(event.target.value)} aria-label="곡">
        {SONGS.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title} · {item.artist}
          </option>
        ))}
      </select>
      <form
        className="kr-tipform"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={300} rows={3} placeholder="이 곡 부를 때 도움이 된 요령을 적어 주세요" aria-label="꿀팁" />
        <div className="kq-row">
          <input value={nickname} maxLength={12} onChange={(event) => setNickname(event.target.value)} aria-label="닉네임" />
          <select value={region} onChange={(event) => setRegion(event.target.value)} aria-label="지역">
            <option value="">지역</option>
            {REGIONS.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
          <select value={phrase} onChange={(event) => setPhrase(event.target.value)} aria-label="소절">
            <option value="">곡 전체</option>
            {song?.phrases.map((item, index) => (
              <option key={item.id} value={index}>
                {index + 1}. {item.text.slice(0, 14)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="kq-btn kq-btn--primary" disabled={body.trim().length < 2}>
          꿀팁 올리기
        </button>
      </form>
      <TipList tips={tips} phraseText={(index) => `소절 ${index + 1}`} onLiked={(tip) => setTips(tips.map((t) => (t.id === tip.id ? tip : t)))} />
    </section>
  )
}

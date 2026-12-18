import { useCallback, useEffect, useState } from 'react'
import { adminApi, api, ApiError, type AdminRoom, type AdminStats, type FeedTip } from './api'
import { kSongOf } from './catalog'
import { CoverArt } from './CoverArt'
import { remainingText } from './hooks'
import { MenuIcon } from './ui'
import './kiosk.css'

const PIN_KEY = 'kiosk.counterPin'

function savedPin(): string {
  try {
    return sessionStorage.getItem(PIN_KEY) ?? ''
  } catch {
    return ''
  }
}

/**
 * 카운터(POS) 화면: #/counter. 열린 방, 남은 곡·시간, 지금 부르는 곡을 보고 곡·시간을 넣거나 방을 닫는다.
 * 서버의 KIOSK_ADMIN_PIN(기본 0000)으로 들어온다. PIN은 이 탭이 열려 있는 동안만 기억한다.
 */
export default function CounterPage() {
  const [pin, setPin] = useState(savedPin)
  const [input, setInput] = useState('')
  const [rooms, setRooms] = useState<AdminRoom[]>([])
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [tips, setTips] = useState<FeedTip[]>([])
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [mode, setMode] = useState<'songs' | 'time'>('songs')
  const [amount, setAmount] = useState(5)

  const refresh = useCallback(() => {
    if (!pin) return
    Promise.all([adminApi.rooms(pin), adminApi.stats(pin), api.tipsFeed('new', 10)])
      .then(([nextRooms, nextStats, nextTips]) => {
        setRooms(nextRooms)
        setStats(nextStats)
        setTips(nextTips)
        setError(null)
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.status === 403) {
          setPin('')
          try {
            sessionStorage.removeItem(PIN_KEY)
          } catch {
            // 무시
          }
        }
        setError(cause instanceof Error ? cause.message : '불러오지 못했어요.')
      })
  }, [pin])

  useEffect(() => {
    if (!pin) return
    const first = window.setTimeout(refresh, 0)
    const timer = window.setInterval(refresh, 4000)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [pin, refresh])

  const run = (job: () => Promise<unknown>, done: string) => {
    job()
      .then(() => {
        setMessage(done)
        window.setTimeout(() => setMessage(null), 2000)
        refresh()
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '실패했어요.'))
  }

  if (!pin) {
    return (
      <div className="kq kc" data-theme="dark">
        <form
          className="kc-login"
          onSubmit={(event) => {
            event.preventDefault()
            try {
              sessionStorage.setItem(PIN_KEY, input)
            } catch {
              // 무시
            }
            setPin(input)
          }}
        >
          <MenuIcon page="counter" />
          <h1>카운터</h1>
          <p className="kq-muted">매장 관리 PIN을 넣으세요. (서버 KIOSK_ADMIN_PIN, 기본 0000)</p>
          <input value={input} type="password" inputMode="numeric" maxLength={8} autoFocus onChange={(event) => setInput(event.target.value)} aria-label="카운터 PIN" />
          <button type="submit" className="kq-btn kq-btn--primary kq-btn--big" disabled={!input}>
            들어가기
          </button>
          {error && <p className="kq-error">{error}</p>}
        </form>
      </div>
    )
  }

  return (
    <div className="kq kc" data-theme="dark">
      <header className="kc-top">
        <h1>
          <MenuIcon page="counter" /> VOICE LAB 카운터
        </h1>
        <a className="kq-btn" href="#/kiosk">
          키오스크 화면
        </a>
      </header>
      {stats && (
        <dl className="kc-stats">
          <div>
            <dt>열린 방</dt>
            <dd>{stats.openRooms}</dd>
          </div>
          <div>
            <dt>오늘 부른 곡</dt>
            <dd>{stats.playsToday}</dd>
          </div>
          <div>
            <dt>오늘 점수 기록</dt>
            <dd>{stats.scoresToday}</dd>
          </div>
          <div>
            <dt>회원</dt>
            <dd>{stats.members}</dd>
          </div>
          <div>
            <dt>꿀팁</dt>
            <dd>{stats.tips}</dd>
          </div>
        </dl>
      )}
      {error && <p className="kq-error">{error}</p>}
      {message && <p className="kc-message">{message}</p>}

      <section className="kc-open kq-glass">
        <h2 className="kq-h">새 방 열기</h2>
        <div className="kq-row">
          <select value={mode} onChange={(event) => setMode(event.target.value as 'songs' | 'time')} aria-label="방식">
            <option value="songs">곡 수</option>
            <option value="time">시간</option>
          </select>
          <input type="number" min={1} max={mode === 'songs' ? 99 : 240} value={amount} onChange={(event) => setAmount(Number(event.target.value))} aria-label="양" />
          <span>{mode === 'songs' ? '곡' : '분'}</span>
          <button type="button" className="kq-btn kq-btn--primary" onClick={() => run(() => adminApi.openRoom(pin, mode === 'songs' ? { mode, songs: amount } : { mode, seconds: amount * 60 }), '방을 열었어요')}>
            열기
          </button>
        </div>
        <p className="kq-muted kq-small">키오스크 화면은 처음 켤 때 스스로 방을 열어요. 여기서 연 방은 폰 리모컨 번호로 바로 들어갈 수 있어요.</p>
      </section>

      <section className="kc-rooms">
        {rooms.length === 0 && <p className="kq-muted">열린 방이 없어요.</p>}
        {rooms.map((room) => {
          const playing = room.nowPlaying ? kSongOf(room.nowPlaying.songId) : undefined
          const low = room.mode === 'songs' ? (room.songsLeft ?? 0) <= 1 : (room.secondsLeft ?? 0) <= 300
          return (
            <article key={room.id} className="kc-room" data-state={room.nowPlaying ? 'playing' : room.expired ? 'expired' : 'idle'}>
              <header>
                <b>ROOM {room.code}</b>
                <span className="kc-room__state">{room.nowPlaying ? '노래 중' : room.expired ? '시간·곡 끝' : '대기'}</span>
              </header>
              <p className={low ? 'kc-room__left is-low' : 'kc-room__left'}>
                {room.mode === 'songs' ? '남은 곡' : '남은 시간'} <b>{remainingText(room)}</b>
              </p>
              <div className="kc-room__now">
                {playing ? (
                  <>
                    <CoverArt song={playing} showText={false} />
                    <span>
                      <b>{playing.title}</b>
                      <small>{playing.artist}</small>
                    </span>
                  </>
                ) : (
                  <span className="kq-muted">부르는 곡 없음</span>
                )}
              </div>
              <p className="kq-muted kq-small">
                예약 {room.queue.length}곡 · {new Date(room.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })} 입실
              </p>
              <div className="kq-row">
                {room.mode === 'songs' ? (
                  <>
                    <button type="button" className="kq-btn kq-btn--small" onClick={() => run(() => adminApi.credit(pin, room.id, { songs: 1 }), `ROOM ${room.code} +1곡`)}>
                      +1곡
                    </button>
                    <button type="button" className="kq-btn kq-btn--small" onClick={() => run(() => adminApi.credit(pin, room.id, { songs: 3 }), `ROOM ${room.code} +3곡`)}>
                      +3곡
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" className="kq-btn kq-btn--small" onClick={() => run(() => adminApi.credit(pin, room.id, { seconds: 600 }), `ROOM ${room.code} +10분`)}>
                      +10분
                    </button>
                    <button type="button" className="kq-btn kq-btn--small" onClick={() => run(() => adminApi.credit(pin, room.id, { seconds: 1800 }), `ROOM ${room.code} +30분`)}>
                      +30분
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="kq-btn kq-btn--small kc-close"
                  onClick={() => {
                    if (window.confirm(`ROOM ${room.code}을 닫을까요? 키오스크는 새 손님 화면으로 바뀌어요.`)) run(() => adminApi.closeRoom(pin, room.id), `ROOM ${room.code}을 닫았어요`)
                  }}
                >
                  방 닫기
                </button>
              </div>
            </article>
          )
        })}
      </section>

      <section className="kq-glass">
        <h2 className="kq-h">최근 꿀팁 관리</h2>
        {tips.length === 0 ? (
          <p className="kq-muted">꿀팁이 없어요.</p>
        ) : (
          <ul className="kc-tips">
            {tips.map((tip) => (
              <li key={tip.id}>
                <span>
                  <b>{tip.nickname}</b> · {kSongOf(tip.songId)?.title ?? tip.songId}
                </span>
                <p>{tip.body}</p>
                <button type="button" className="kq-btn kq-btn--small" onClick={() => run(() => adminApi.hideTip(pin, tip.id), '꿀팁을 숨겼어요')}>
                  숨기기
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

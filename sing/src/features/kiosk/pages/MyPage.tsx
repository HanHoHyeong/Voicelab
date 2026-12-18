import { useEffect, useState } from 'react'
import { memberApi, type HistoryRow, type MeInfo } from '../api'
import { kSongOf } from '../catalog'
import { useKiosk } from '../context'
import { ArtistBadge, CoverArt } from '../CoverArt'
import { Empty, PageHead } from '../ui'

export function MyPage() {
  const { member, requireLogin, logout, openSong, go } = useKiosk()
  const [me, setMe] = useState<MeInfo | null>(null)
  const [history, setHistory] = useState<HistoryRow[]>([])
  const token = member?.token ?? null

  useEffect(() => {
    if (!token) return
    let alive = true
    Promise.all([memberApi.me(token), memberApi.history(token, 30)])
      .then(([info, rows]) => {
        if (!alive) return
        setMe(info)
        setHistory(rows)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [token])

  if (!member) {
    return (
      <div className="kq-page">
        <PageHead title="내 기록" sub="부른 곡, 점수, 전국 순위를 모아 봐요" />
        <Empty title="로그인하면 내 기록이 쌓여요">
          <p className="kq-muted">닉네임과 숫자 4자리 PIN. 다른 매장 키오스크에서도 같은 기록을 봐요.</p>
          <button type="button" className="kq-btn kq-btn--primary kq-btn--big" onClick={() => requireLogin()}>
            로그인 / 회원 만들기
          </button>
        </Empty>
      </div>
    )
  }

  const stats = me?.stats
  return (
    <div className="kq-page">
      <PageHead title="내 기록">
        <button type="button" className="kq-btn" onClick={logout}>
          로그아웃
        </button>
      </PageHead>
      <section className="kq-profilecard">
        <ArtistBadge name={member.profile.nickname} className="kq-artistbadge--big" />
        <div>
          <h2>{member.profile.nickname}</h2>
          <p className="kq-muted">{member.profile.region ?? '지역 비공개'}</p>
        </div>
        <dl className="kq-statgrid">
          <div>
            <dt>부른 횟수</dt>
            <dd>{stats?.plays ?? 0}</dd>
          </div>
          <div>
            <dt>최고 점수</dt>
            <dd>{stats?.best ?? '–'}</dd>
          </div>
          <div>
            <dt>평균</dt>
            <dd>{stats?.average ?? '–'}</dd>
          </div>
          <div>
            <dt>애창곡</dt>
            <dd>
              <button type="button" className="kq-link" onClick={() => go('favorites')}>
                {stats?.favorites ?? 0}곡
              </button>
            </dd>
          </div>
        </dl>
      </section>
      <section className="kq-glass">
        <h2 className="kq-h">최근 부른 곡</h2>
        {history.length === 0 ? (
          <p className="kq-muted">아직 기록이 없어요. 로그인한 채로 끝까지 부르면 여기 남아요.</p>
        ) : (
          <ol className="kq-history">
            {history.map((row) => {
              const song = kSongOf(row.songId)
              return (
                <li key={row.id}>
                  {song && <CoverArt song={song} showText={false} className="kq-history__art" />}
                  <button type="button" className="kq-history__title" onClick={() => song && openSong(song)}>
                    <b>{song?.title ?? row.songId}</b>
                    <small>{new Date(row.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
                  </button>
                  <span className="kq-history__score">{row.score}</span>
                  <span className="kq-muted kq-small">
                    전국 {row.rank}위 / {row.total}명
                  </span>
                </li>
              )
            })}
          </ol>
        )}
      </section>
    </div>
  )
}

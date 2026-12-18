import { useEffect, useMemo, useState } from 'react'
import { midiToNoteName } from '../../../core/music'
import { SONGS } from '../../../data/songs'
import { api, type FeedTip } from '../api'
import { kSongOf } from '../catalog'
import { highestNote, songSkills, SKILL_LABELS } from '../coaching'
import { useKiosk, type PageId } from '../context'
import { CoverArt } from '../CoverArt'
import { songRange } from '../hooks'
import { MenuIcon, SongTile } from '../ui'

const MENU: { page: PageId; label: string; sub: string; tone: string }[] = [
  { page: 'chart', label: '인기차트', sub: '가요 TOP100', tone: 'pink' },
  { page: 'search', label: '곡 검색', sub: '제목·가수·초성·번호', tone: 'cyan' },
  { page: 'artists', label: '가수별', sub: '가수로 고르기', tone: 'violet' },
  { page: 'favorites', label: '애창곡', sub: '내가 담은 곡', tone: 'red' },
  { page: 'ranking', label: '랭킹', sub: '명예의 전당·지역 대항전', tone: 'amber' },
  { page: 'community', label: '꿀팁 광장', sub: '전국 사람들의 요령', tone: 'green' },
  { page: 'lessons', label: '보컬 강의', sub: '발성·호흡·표현', tone: 'blue' },
  { page: 'my', label: '내 기록', sub: '점수·순위·통계', tone: 'orange' },
]

export function HomePage() {
  const { songs, go, play, openSong } = useKiosk()
  const featured = useMemo(() => SONGS.find((song) => song.coverUrl) ?? SONGS[0], [])
  const featuredK = featured ? kSongOf(featured.id) : undefined
  const skills = useMemo(() => (featured ? songSkills(featured).slice(0, 4) : []), [featured])
  const top = featured ? highestNote(featured) : null
  const top10 = songs.filter((song) => song.rank !== null).slice(0, 10)
  const [played, setPlayed] = useState<{ songId: string; plays: number }[]>([])
  const [tips, setTips] = useState<FeedTip[]>([])

  useEffect(() => {
    api.chart(5).then(setPlayed).catch(() => setPlayed([]))
    api.tipsFeed('top', 3).then(setTips).catch(() => setTips([]))
  }, [])

  return (
    <div className="kq-home2">
      {featured && featuredK && (
        <section className="kq-hero" aria-label="오늘의 연습곡">
          {featuredK.cover && <div className="kq-hero__bg" style={{ backgroundImage: `url("${featuredK.cover}")` }} aria-hidden="true" />}
          <button type="button" className="kq-hero__art" onClick={() => openSong(featuredK)} aria-label="곡 정보">
            <CoverArt song={featuredK} />
          </button>
          <div className="kq-hero__body">
            <p className="kq-hero__eyebrow">오늘의 연습곡 · 코칭 완비</p>
            <h2>{featured.title}</h2>
            <p className="kq-hero__artist">{featured.artist}</p>
            <p className="kq-hero__meta">
              <span className="kq-pill kq-pill--num">{featuredK.number}</span>
              <span className="kq-pill">음역 {songRange(featured)}</span>
              {top && <span className="kq-pill kq-pill--hot">최고음 {midiToNoteName(top.midi)}</span>}
              {skills.map((skill) => (
                <span key={skill.tag} className="kq-pill">
                  {SKILL_LABELS[skill.tag]}
                </span>
              ))}
            </p>
            <p className="kq-hero__desc">가사·음정·표현·발성 네 겹 코칭, 소절 집중연습, 전국 순위까지 들어 있는 곡이에요.</p>
            <div className="kq-row">
              <button type="button" className="kq-btn kq-btn--primary kq-btn--big" onClick={() => play(featuredK)}>
                ▶ 바로 부르기
              </button>
              <button type="button" className="kq-btn kq-btn--big" onClick={() => openSong(featuredK)}>
                곡 정보·구간 연습
              </button>
            </div>
          </div>
        </section>
      )}

      <nav className="kq-menu" aria-label="메뉴">
        {MENU.map((item) => (
          <button key={item.page} type="button" className="kq-menu__tile" data-tone={item.tone} onClick={() => go(item.page)}>
            <MenuIcon page={item.page} />
            <b>{item.label}</b>
            <small>{item.sub}</small>
          </button>
        ))}
      </nav>

      <section className="kq-shelf" aria-label="인기차트 TOP 10">
        <header className="kq-shelf__head">
          <h2>
            인기차트 <span>TOP 10</span>
          </h2>
          <button type="button" className="kq-btn kq-btn--small" onClick={() => go('chart')}>
            전체 보기
          </button>
        </header>
        <div className="kq-shelf__row">
          {top10.map((song) => (
            <SongTile key={song.key} song={song} />
          ))}
        </div>
      </section>

      <div className="kq-home2__cols">
        <section className="kq-glass">
          <h2 className="kq-h">이 매장에서 많이 부른 곡</h2>
          {played.length === 0 ? (
            <p className="kq-muted kq-small">아직 부른 곡이 없어요. 첫 곡의 주인공이 되어 보세요.</p>
          ) : (
            <ol className="kq-minirank">
              {played.map((row, index) => {
                const song = kSongOf(row.songId)
                if (!song) return null
                return (
                  <li key={row.songId}>
                    <span className="kq-minirank__no">{index + 1}</span>
                    <CoverArt song={song} showText={false} className="kq-minirank__art" />
                    <button type="button" onClick={() => openSong(song)}>
                      <b>{song.title}</b>
                      <small>{song.artist}</small>
                    </button>
                    <span className="kq-muted kq-small">{row.plays}회</span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
        <section className="kq-glass">
          <h2 className="kq-h">
            꿀팁 광장 인기글
            <button type="button" className="kq-link" onClick={() => go('community')}>
              더 보기
            </button>
          </h2>
          {tips.length === 0 ? (
            <p className="kq-muted kq-small">아직 꿀팁이 없어요. 리모컨이나 꿀팁 광장에서 남겨 보세요.</p>
          ) : (
            <ul className="kq-tips">
              {tips.map((tip) => (
                <li key={tip.id}>
                  <p className="kq-tips__body">{tip.body}</p>
                  <p className="kq-tips__meta">
                    <span>
                      {tip.nickname}
                      {tip.region && ` · ${tip.region}`} · {kSongOf(tip.songId)?.title ?? tip.songId}
                    </span>
                    <span>도움돼요 {tip.likes}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

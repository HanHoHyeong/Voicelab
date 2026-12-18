import type { ReactNode } from 'react'
import type { KSong } from './catalog'
import { useKiosk, type PageId } from './context'
import { CoverArt } from './CoverArt'

/** 메뉴 아이콘(24 격자, 선 아이콘) */
export function MenuIcon({ page }: { page: PageId | 'counter' }) {
  const paths: Record<string, ReactNode> = {
    home: <path d="M3 11.5 12 4l9 7.5M6 10v10h12V10" />,
    chart: (
      <>
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 5 5" />
      </>
    ),
    artists: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
      </>
    ),
    favorites: <path d="M12 20s-7.5-4.6-7.5-10A4.4 4.4 0 0 1 12 7.4 4.4 4.4 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z" />,
    queue: (
      <>
        <path d="M4 6h12M4 12h12M4 18h8" />
        <path d="m17 15 4 3-4 3z" />
      </>
    ),
    ranking: (
      <>
        <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z" />
        <path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" />
      </>
    ),
    community: (
      <>
        <path d="M4 5h16v11H9l-5 4z" />
        <path d="M8 9h8M8 12h5" />
      </>
    ),
    lessons: (
      <>
        <rect x="3" y="5" width="18" height="13" rx="2" />
        <path d="m10 9 5 2.5-5 2.5z" />
      </>
    ),
    my: (
      <>
        <rect x="4" y="3" width="16" height="18" rx="3" />
        <circle cx="12" cy="10" r="3" />
        <path d="M7.5 17c1-2 2.6-3 4.5-3s3.5 1 4.5 3" />
      </>
    ),
    counter: (
      <>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </>
    ),
  }
  return (
    <svg className="kq-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[page] ?? paths.home}
    </svg>
  )
}

export function HeartButton({ song, big = false }: { song: KSong; big?: boolean }) {
  const { favorites, toggleFavorite } = useKiosk()
  const on = favorites.has(song.number)
  return (
    <button type="button" className={big ? 'kq-heart kq-heart--big' : 'kq-heart'} aria-pressed={on} aria-label={on ? '애창곡에서 빼기' : '애창곡에 담기'} onClick={() => toggleFavorite(song)}>
      {on ? '♥' : '♡'}
    </button>
  )
}

/** 곡 한 줄: 순위, 커버, 번호, 제목·가수, 애창곡, 부르기·예약 */
export function SongRow({ song, showRank = true }: { song: KSong; showRank?: boolean }) {
  const { play, reserve, openSong } = useKiosk()
  return (
    <li className="kq-row-song" data-ready={song.songId ? true : undefined}>
      {showRank && <span className="kq-row-song__rank" data-top={song.rank !== null && song.rank <= 3 ? true : undefined}>{song.rank ?? '–'}</span>}
      <button type="button" className="kq-row-song__art" onClick={() => openSong(song)} aria-label={`${song.title} 곡 정보`}>
        <CoverArt song={song} showText={false} />
      </button>
      <span className="kq-row-song__num">{song.number}</span>
      <button type="button" className="kq-row-song__title" onClick={() => openSong(song)}>
        <b>{song.title}</b>
        <small>{song.artist}</small>
      </button>
      {song.songId ? <span className="kq-tag kq-tag--ready">코칭</span> : <span className="kq-tag">MR</span>}
      <HeartButton song={song} />
      <span className="kq-row-song__act">
        <button type="button" className="kq-play" onClick={() => play(song)} aria-label={`${song.title} 부르기`}>
          ▶ 부르기
        </button>
        <button type="button" className="kq-mini" onClick={() => reserve(song)}>
          예약
        </button>
        <button type="button" className="kq-mini" onClick={() => reserve(song, true)}>
          우선
        </button>
      </span>
    </li>
  )
}

/** 커버가 큰 곡 카드(가로 목록, 추천) */
export function SongTile({ song, label }: { song: KSong; label?: string }) {
  const { play, openSong } = useKiosk()
  return (
    <article className="kq-tile" data-ready={song.songId ? true : undefined}>
      <button type="button" className="kq-tile__art" onClick={() => openSong(song)} aria-label={`${song.title} 곡 정보`}>
        <CoverArt song={song} />
        {song.rank !== null && <span className="kq-tile__rank">{song.rank}</span>}
        {label && <span className="kq-tile__label">{label}</span>}
      </button>
      <p className="kq-tile__num">{song.number}</p>
      <h3 className="kq-tile__title">{song.title}</h3>
      <p className="kq-tile__artist">{song.artist}</p>
      <button type="button" className="kq-play kq-play--block" onClick={() => play(song)}>
        ▶ 부르기
      </button>
    </article>
  )
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="kq-pagehead">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="kq-pagehead__side">{children}</div>}
    </header>
  )
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (id: T) => void }) {
  return (
    <div className="kq-tabs" role="tablist">
      {options.map((option) => (
        <button key={option.id} type="button" role="tab" aria-selected={value === option.id} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Pager({ page, pages, size, total, onPage }: { page: number; pages: number; size: number; total: number; onPage: (page: number) => void }) {
  if (pages <= 1) return null
  return (
    <div className="kq-pager" role="group" aria-label="쪽">
      <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label="앞 쪽">
        ◀
      </button>
      {Array.from({ length: pages }, (_, i) => (
        <button key={i} type="button" aria-pressed={i === page} onClick={() => onPage(i)}>
          {i * size + 1}~{Math.min(total, (i + 1) * size)}
        </button>
      ))}
      <button type="button" disabled={page >= pages - 1} onClick={() => onPage(page + 1)} aria-label="다음 쪽">
        ▶
      </button>
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="kq-emptybox">
      <b>{title}</b>
      {children}
    </div>
  )
}

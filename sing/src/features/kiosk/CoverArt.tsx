import type { KSong } from './catalog'

/**
 * 앨범 커버. 커버 파일이 있으면 그 사진을, 없으면 곡 제목·가수로 늘 같은 그림을 그린다.
 * 그림은 곡마다 색 두 개와 무늬(LP·줄무늬·노을·별빛) 하나를 골라 노래방 곡 썸네일처럼 보이게 한다.
 */
export function CoverArt({ song, className, showText = true }: { song: Pick<KSong, 'title' | 'artist' | 'cover' | 'number'>; className?: string; showText?: boolean }) {
  if (song.cover) return <img className={`kq-cover ${className ?? ''}`} src={song.cover} alt="" loading="lazy" />
  const seed = hash(`${song.title}|${song.artist}`)
  const hueA = seed % 360
  const hueB = (hueA + 40 + ((seed >> 9) % 140)) % 360
  const pattern = (seed >> 4) % 4
  const id = `c${song.number}`
  const lines = splitTitle(song.title)
  return (
    <svg className={`kq-cover ${className ?? ''}`} viewBox="0 0 100 100" role="img" aria-label={`${song.title} 커버`}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={`hsl(${hueA} 70% 46%)`} />
          <stop offset="1" stopColor={`hsl(${hueB} 75% 22%)`} />
        </linearGradient>
        <radialGradient id={`${id}r`} cx="0.75" cy="0.25" r="0.6">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${id}g)`} />
      {pattern === 0 && (
        <g fill="none" stroke="#fff" strokeOpacity="0.16">
          {[44, 38, 32, 26, 20].map((r) => (
            <circle key={r} cx="70" cy="34" r={r} />
          ))}
          <circle cx="70" cy="34" r="6" fill="#fff" fillOpacity="0.25" />
        </g>
      )}
      {pattern === 1 && (
        <g stroke="#fff" strokeOpacity="0.14" strokeWidth="5">
          {[-40, -20, 0, 20, 40, 60, 80].map((x) => (
            <line key={x} x1={x} y1="0" x2={x + 60} y2="100" />
          ))}
        </g>
      )}
      {pattern === 2 && (
        <g>
          <circle cx="64" cy="40" r="20" fill={`hsl(${(hueA + 30) % 360} 95% 70%)`} fillOpacity="0.55" />
          {[52, 60, 68].map((y, i) => (
            <path key={y} d={`M0 ${y} Q25 ${y - 5} 50 ${y} T100 ${y}`} fill="none" stroke="#fff" strokeOpacity={0.25 - i * 0.05} strokeWidth="2" />
          ))}
        </g>
      )}
      {pattern === 3 && (
        <g fill="#fff">
          {Array.from({ length: 14 }, (_, i) => (
            <circle key={i} cx={((seed >> (i % 16)) % 90) + 5} cy={((seed >> ((i + 5) % 16)) % 55) + 5} r={((i * 7 + seed) % 5) + 1.5} fillOpacity={0.1 + ((i * 3) % 5) / 20} />
          ))}
        </g>
      )}
      <rect width="100" height="100" fill={`url(#${id}r)`} />
      {showText && (
        <g fill="#fff" fontFamily="var(--font)" fontWeight="800">
          {lines.map((line, i) => (
            <text key={i} x="8" y={70 + i * 13 - (lines.length - 1) * 6} fontSize={lines.length > 1 ? 11 : 13}>
              {line}
            </text>
          ))}
          <text x="8" y="92" fontSize="6.5" fontWeight="600" fillOpacity="0.8">
            {clip(song.artist, 22)}
          </text>
        </g>
      )}
    </svg>
  )
}

/** 동그란 가수 얼굴 대신 쓰는 이니셜 배지 */
export function ArtistBadge({ name, className }: { name: string; className?: string }) {
  const seed = hash(name)
  const hue = seed % 360
  return (
    <span className={`kq-artistbadge ${className ?? ''}`} style={{ background: `linear-gradient(135deg, hsl(${hue} 75% 55%), hsl(${(hue + 60) % 360} 70% 30%))` }} aria-hidden="true">
      {[...name.replace(/[^가-힣A-Za-z0-9]/g, '')].slice(0, 2).join('') || '♪'}
    </span>
  )
}

function hash(text: string): number {
  let value = 2166136261
  for (const char of text) {
    value ^= char.charCodeAt(0)
    value = Math.imul(value, 16777619) >>> 0
  }
  return value
}

function clip(text: string, max: number): string {
  return [...text].length > max ? `${[...text].slice(0, max - 1).join('')}…` : text
}

/** 제목을 커버에 두 줄까지. 괄호 속 부제는 뺀다 */
function splitTitle(title: string): string[] {
  const main = title.replace(/\(.*?\)/g, '').trim() || title
  const chars = [...main]
  if (chars.length <= 8) return [main]
  const cut = main.lastIndexOf(' ', 9)
  if (cut > 2) return [main.slice(0, cut), clip(main.slice(cut + 1), 9)]
  return [chars.slice(0, 8).join(''), clip(chars.slice(8).join(''), 9)]
}

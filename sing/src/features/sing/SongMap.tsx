import type { Song } from '../../core/types'
import type { Grade } from './judge'

interface SongMapProps {
  song: Song
  /** 세로축 범위(MIDI). 이 범위 밖은 잘린다. */
  lowMidi: number
  highMidi: number
  /** 키 변경(반음). 노트가 그만큼 위아래로 움직인다. */
  transpose: number
  /** 내 음역. 주면 띠로 깔고, 띠 밖의 음만 진하게 칠한다. */
  band?: { lowMidi: number; highMidi: number } | null
  /** 노트별 판정. 주면 맞은 음만 청록, 벗어난 음은 흐리게 칠한다(아직 안 부른 노트는 null). */
  grades?: (Grade | null)[]
  label: string
}

/** 판정을 지도의 세 가지 칠로: 맞음(Perfect·Great·Good), 벗어남(Bad), 안 부름 */
function judgedState(grade: Grade | null | undefined): 'hit' | 'miss' | 'none' {
  if (!grade) return 'none'
  return grade === 'bad' ? 'miss' : 'hit'
}

/**
 * 곡 전체 멜로디를 한 장에 편 지도. 가로는 곡 시간, 세로는 음높이고 아래에 구간 이름을 둔다.
 * 준비 화면에서는 내 음역 띠와 띠 밖의 음을, 결과 화면에서는 노트별 판정을 보여 준다(docs/design/DESIGN.md 5절 곡 지도).
 */
export function SongMap({ song, lowMidi, highMidi, transpose, band, grades, label }: SongMapProps) {
  const rows = highMidi - lowMidi + 1
  const rowTop = (midi: number) => highMidi - midi
  const percent = (value: number, total: number) => `${Math.max(0, Math.min(100, (value / total) * 100))}%`
  const bandVisible = band && band.highMidi >= lowMidi && band.lowMidi <= highMidi

  return (
    <figure className="sing-map">
      <div className="sing-map__plot">
        <svg viewBox={`0 0 ${song.duration} ${rows}`} preserveAspectRatio="none" role="img" aria-label={label}>
          {band && (
            <rect
              className="sing-map__band"
              x={0}
              width={song.duration}
              y={rowTop(band.highMidi)}
              height={band.highMidi - band.lowMidi + 1}
            />
          )}
          <g className="sing-map__notes" style={{ transform: `translateY(${-transpose}px)` }}>
            {song.notes.map((note, index) => {
              const sung = note.midi + transpose
              return (
                <line
                  key={index}
                  x1={note.start}
                  x2={note.start + note.duration}
                  y1={rowTop(note.midi) + 0.5}
                  y2={rowTop(note.midi) + 0.5}
                  data-state={grades ? judgedState(grades[index]) : undefined}
                  data-out={band ? sung < band.lowMidi || sung > band.highMidi : undefined}
                />
              )
            })}
          </g>
        </svg>
        {bandVisible && (
          <span
            className="sing-map__band-label"
            style={{ top: percent((rowTop(band.highMidi) + rowTop(band.lowMidi) + 1) / 2, rows) }}
            aria-hidden="true"
          >
            내 음역
          </span>
        )}
      </div>
      <div className="sing-map__labels" aria-hidden="true">
        {song.sections.map((section) => (
          <span
            key={section.id}
            style={{ left: percent(section.start, song.duration), width: percent(section.end - section.start, song.duration) }}
          >
            {section.label}
          </span>
        ))}
      </div>
    </figure>
  )
}

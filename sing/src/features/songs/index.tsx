import { useState } from 'react'
import { songPitchRange } from '../../core/music'
import type { Song } from '../../core/types'
import { SONGS, selectSong, selectedSong } from '../../data/songs'
import { rangeText, songTimeText } from '../range/format'
import { filterSongs } from './catalog'
import './songs.css'

/** 곡 선택 화면. 곡을 고르면 그 곡의 준비 화면이 열린다(추천 키는 준비 화면에서 본다). */
export default function SongsPage() {
  const [query, setQuery] = useState('')
  const [currentId] = useState(() => selectedSong().id)
  const songs = filterSongs(SONGS, query)

  const choose = (song: Song) => {
    selectSong(song.id)
    window.location.hash = '/sing'
  }

  return (
    <section className="songs" aria-labelledby="songs-title">
      <header className="songs-head">
        <div className="songs-head__title">
          <h1 id="songs-title">곡 선택</h1>
          <p className="songs-head__count">
            {query.trim() === '' ? `${SONGS.length}곡` : `${SONGS.length}곡 중 ${songs.length}곡`}
          </p>
        </div>
        <input
          type="search"
          className="songs-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="제목이나 가수로 찾기"
          aria-label="곡 검색"
        />
      </header>

      {songs.length === 0 ? (
        <div className="songs-empty">
          <p>‘{query.trim()}’에 맞는 곡이 없어요.</p>
          <button type="button" className="songs-clear" onClick={() => setQuery('')}>
            검색어 지우기
          </button>
        </div>
      ) : (
        <>
          <div className="songs-cols" aria-hidden="true">
            <span>곡</span>
            <span>길이</span>
            <span>빠르기</span>
            <span>음역</span>
          </div>
          <ul className="songs-list">
            {songs.map((song) => (
              <li key={song.id}>
                <SongRow song={song} current={song.id === currentId} onChoose={choose} />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

interface SongRowProps {
  song: Song
  /** 지금 노래 화면에 올라가 있는 곡인지 */
  current: boolean
  onChoose: (song: Song) => void
}

function SongRow({ song, current, onChoose }: SongRowProps) {
  const { lowMidi, highMidi } = songPitchRange(song)
  const time = songTimeText(song.duration)
  const bpm = `${song.bpm} BPM`
  const pitch = rangeText(lowMidi, highMidi)
  const label = [`${song.title}, ${song.artist}`, `길이 ${time}`, `빠르기 ${bpm}`, `음역 ${pitch}`, current ? '지금 고른 곡' : null]
    .filter(Boolean)
    .join(', ')

  // 폰에서는 길이·빠르기·음역을 가수 아래 한 줄로, 넓은 화면에서는 칸으로 나눠 보인다(CSS가 한쪽만 보인다).
  return (
    <button
      type="button"
      className="songs-row"
      aria-current={current ? 'true' : undefined}
      aria-label={`${label}. 이 곡 부르기`}
      onClick={() => onChoose(song)}
    >
      <SongCover url={song.coverUrl} />
      <span className="songs-row__name">
        <strong>{song.title}</strong>
        <span>
          {song.artist}
          {current && <em>지금 고른 곡</em>}
        </span>
        <span className="songs-row__meta">
          {time} · {bpm} · {pitch}
        </span>
      </span>
      <span className="songs-row__fact">{time}</span>
      <span className="songs-row__fact">{bpm}</span>
      <span className="songs-row__fact">{pitch}</span>
    </button>
  )
}

/** 앨범 커버. 커버가 없는 곡은 같은 크기의 빈 상자를 둬서 제목이 줄마다 같은 자리에서 시작한다. */
function SongCover({ url }: { url?: string }) {
  if (!url) return <span className="songs-cover" aria-hidden="true" />
  return <img className="songs-cover" src={url} alt="" width={48} height={48} loading="lazy" decoding="async" />
}

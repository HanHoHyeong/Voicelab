import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { midiToNoteName } from '../../../core/music'
import { SONGS } from '../../../data/songs'
import { formatTranspose } from '../../sing/viewModes'
import type { QueueEntry } from '../api'
import { kSongOf, songNumber } from '../catalog'
import { highestNote, lessonsFor, songSkills } from '../coaching'
import { CoverArt } from '../CoverArt'
import { songRange, useTips } from '../hooks'
import { LayerSwitches } from '../KaraokeScreen'
import { SkillChips, TipList } from '../parts'
import { layersLabel, type LayerId, type Layers } from '../views'

const songOf = (id: string) => SONGS.find((song) => song.id === id)

export function Intro({
  entry,
  seconds,
  layers,
  onToggleLayer,
  onStart,
  onHold,
  onLesson,
}: {
  entry: QueueEntry
  seconds: number
  layers: Layers
  onToggleLayer: (id: LayerId) => void
  onStart: () => void
  onHold: () => void
  onLesson: (id: string) => void
}) {
  const song = songOf(entry.songId)
  const ksong = kSongOf(entry.songId)
  const [left, setLeft] = useState(seconds)
  const [paused, setPaused] = useState(false)
  const skills = useMemo(() => (song ? songSkills(song).slice(0, 5) : []), [song])
  const [tips] = useTips(entry.songId)
  const top = song ? highestNote(song) : null
  const started = useRef(false)
  const start = useCallback(() => {
    if (started.current) return
    started.current = true
    onStart()
  }, [onStart])
  useEffect(() => {
    if (paused) return
    if (left <= 0) {
      start()
      return
    }
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [left, paused, start])
  if (!song) return null
  return (
    <main className="kq-intro">
      <section className="kq-title-card">
        {ksong && <CoverArt song={ksong} className="kq-title-card__cover" />}
        <div className="kq-title-card__body">
          <p className="kq-title-card__artist">{song.artist}</p>
          <h1>{song.title}</h1>
          <p className="kq-title-card__meta">
            <span className="kq-pill kq-pill--num">{songNumber(song.id)}</span>
            <span className="kq-pill">{formatTranspose(entry.transpose)}</span>
            {entry.rate !== 1 && <span className="kq-pill">템포 {Math.round(entry.rate * 100)}%</span>}
            <span className="kq-pill">음역 {songRange(song)}</span>
            {top && <span className="kq-pill kq-pill--hot">최고음 {midiToNoteName(top.midi + entry.transpose)}</span>}
            <span className="kq-pill">{song.bpm} BPM</span>
          </p>
        </div>
        <div className="kq-title-card__count" aria-live="polite">
          {paused ? '대기' : left}
        </div>
      </section>

      <div className="kq-intro__grid">
        <section className="kq-glass">
          <h2 className="kq-h">이 곡의 포인트</h2>
          <SkillChips tags={skills.map((s) => ({ tag: s.tag, count: s.phrases.length }))} onPick={(tag) => onLesson(lessonsFor([tag], 1)[0])} />
          <p className="kq-muted kq-small">누르면 그 기술 강의가 열려요</p>
        </section>
        <section className="kq-glass">
          <h2 className="kq-h">무엇을 띄울까요?</h2>
          <LayerSwitches layers={layers} onToggle={(id) => { setPaused(true); onToggleLayer(id) }} big />
          <p className="kq-muted kq-small">
            지금: <b>{layersLabel(layers)}</b> · 부르는 중에도 1~4 키나 리모컨으로 켜고 꺼요
          </p>
        </section>
        <section className="kq-glass">
          <h2 className="kq-h">전국 꿀팁</h2>
          <TipList tips={tips} limit={2} />
        </section>
      </div>

      <div className="kq-row kq-intro__actions">
        <button type="button" className="kq-btn kq-btn--primary kq-btn--big" onClick={start}>
          {paused ? '바로 시작' : `${left}초 뒤 시작 · 지금 시작`}
        </button>
        <button type="button" className="kq-btn" onClick={() => setPaused(true)} disabled={paused}>
          잠깐
        </button>
        <button type="button" className="kq-btn" onClick={onHold}>
          예약 화면으로
        </button>
      </div>
    </main>
  )
}


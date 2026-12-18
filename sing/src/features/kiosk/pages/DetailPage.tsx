import { useEffect, useMemo, useState } from 'react'
import { midiToNoteName } from '../../../core/music'
import type { Song } from '../../../core/types'
import { formatTime, formatTranspose } from '../../sing/viewModes'
import { kSongOf, songNumber } from '../catalog'
import { SKILL_LABELS, highestNote, lessonsFor, phraseSkills, songSkills, type SkillTag } from '../coaching'
import { useKiosk } from '../context'
import { CoverArt } from '../CoverArt'
import { songRange, useScores, useTips } from '../hooks'
import { lessonById } from '../lessons'
import { LessonCard, RankList, SkillChips, TipList } from '../parts'
import { HeartButton } from '../ui'

export function DetailPage({ song }: { song: Song }) {
  const { back, reserve, play, practice, openLesson } = useKiosk()
  const ksong = kSongOf(song.id)
  const onBack = back
  const onReserve = (priority: boolean, transpose: number) => ksong && reserve(ksong, priority, transpose)
  const onPractice = (phrase: number) => practice(song.id, phrase)
  const onLesson = (id: string, phrase: number | null) => openLesson(id, song.id, phrase)
  const [transpose, setTranspose] = useState(0)
  const skills = useMemo(() => songSkills(song), [song])
  const top = highestNote(song)
  const lessons = lessonsFor(skills.map((s) => s.tag), 6)
  const board = useScores(song.id)
  const [tips, setTips] = useTips(song.id)
  const [focus, setFocus] = useState<SkillTag | null>(null)
  const phraseSkillList = useMemo(() => song.phrases.map((phrase) => phraseSkills(song, phrase)), [song])
  const shown = song.phrases.map((phrase, index) => ({ phrase, index, tags: phraseSkillList[index] })).filter((row) => !focus || row.tags.includes(focus))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onBack()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack])

  return (
    <main className="kq-detail">
      <section className="kq-panel kq-detail__head">
        <button type="button" className="kq-btn kq-btn--small" onClick={onBack}>
          ← 뒤로
        </button>
        {ksong && <CoverArt song={ksong} className="kq-detail__cover" />}
        <p className="kq-qlist__num kq-big-num">
          {songNumber(song.id)} {ksong?.rank && <span className="kq-pill kq-pill--hot">인기차트 {ksong.rank}위</span>}
        </p>
        <h1>{song.title}</h1>
        <p className="kq-muted">{song.artist}</p>
        <dl className="kq-facts">
          <div>
            <dt>길이</dt>
            <dd>{formatTime(song.duration)}</dd>
          </div>
          <div>
            <dt>빠르기</dt>
            <dd>{song.bpm} BPM</dd>
          </div>
          <div>
            <dt>음역</dt>
            <dd>{songRange(song)}</dd>
          </div>
          {top && (
            <div>
              <dt>최고음</dt>
              <dd>
                {midiToNoteName(top.midi + transpose)}
                {top.phrase >= 0 && <small> 소절 {top.phrase + 1}</small>}
              </dd>
            </div>
          )}
        </dl>
        <div className="kq-stepper" aria-label="예약할 키">
          <span>키</span>
          <button type="button" onClick={() => setTranspose((k) => Math.max(-6, k - 1))} aria-label="키 내리기">
            −
          </button>
          <b>{formatTranspose(transpose)}</b>
          <button type="button" onClick={() => setTranspose((k) => Math.min(6, k + 1))} aria-label="키 올리기">
            +
          </button>
        </div>
        <div className="kq-row">
          {ksong && (
            <button type="button" className="kq-btn kq-btn--primary" onClick={() => play(ksong)}>
              ▶ 바로 부르기
            </button>
          )}
          <button type="button" className="kq-btn" onClick={() => onReserve(false, transpose)}>
            예약
          </button>
          <button type="button" className="kq-btn" onClick={() => onReserve(true, transpose)}>
            우선예약
          </button>
          {ksong && <HeartButton song={ksong} big />}
        </div>
        <h2 className="kq-h">전국 순위</h2>
        <RankList board={board ? { ...board, top: board.top.slice(0, 5) } : null} />
      </section>

      <section className="kq-panel kq-detail__coach">
        <h2 className="kq-h">이 곡에 나오는 기술</h2>
        <SkillChips tags={skills.map((s) => ({ tag: s.tag, count: s.phrases.length }))} onPick={(tag) => setFocus((current) => (current === tag ? null : tag))} />
        <h2 className="kq-h">추천 강의</h2>
        <div className="kq-lessons">
          {lessons.map((id) => {
            const found = lessonById(id)
            return found ? <LessonCard key={id} lesson={found} onOpen={() => onLesson(id, null)} /> : null
          })}
        </div>
        <h2 className="kq-h">
          소절별 집중연습 {focus && <span className="kq-muted">· {SKILL_LABELS[focus]} 나오는 소절 {shown.length}개</span>}
        </h2>
        <ol className="kq-phrases">
          {shown.map(({ phrase, index, tags }) => (
            <li key={phrase.id}>
              <span className="kq-rank__no">{index + 1}</span>
              <span className="kq-phrases__text">
                <b>{phrase.text}</b>
                <span className="kq-phrases__tags">
                  {tags.map((tag) => (
                    <button key={tag} type="button" onClick={() => onLesson(lessonsFor([tag], 1)[0], index)}>
                      {SKILL_LABELS[tag]}
                    </button>
                  ))}
                </span>
              </span>
              <button type="button" className="kq-btn kq-btn--small" onClick={() => onPractice(index)}>
                집중연습
              </button>
            </li>
          ))}
        </ol>
      </section>

      <section className="kq-panel kq-detail__tips">
        <h2 className="kq-h">전국 꿀팁</h2>
        <TipList tips={tips} phraseText={(index) => `소절 ${index + 1}`} onLiked={(tip) => setTips(tips.map((t) => (t.id === tip.id ? tip : t)))} />
      </section>
    </main>
  )
}


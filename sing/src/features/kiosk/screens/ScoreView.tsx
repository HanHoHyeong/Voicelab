import { useEffect, useMemo, useState } from 'react'
import { SONGS } from '../../../data/songs'
import type { ScoreRank } from '../api'
import { songNumber } from '../catalog'
import { lessonsFor, phraseSkills } from '../coaching'
import { useScores } from '../hooks'
import { lessonById } from '../lessons'
import { RankList } from '../parts'

const songOf = (id: string) => SONGS.find((song) => song.id === id)
const SCORE_SECONDS = 20

export interface ScoreScreen {
  name: 'score'
  songId: string
  score: number | null
  rank: ScoreRank | null
  phrases: (number | null)[]
}

const SCORE_WORDS: [number, string][] = [
  [95, '완벽해요! 가수 데뷔각'],
  [85, '훌륭해요! 고음까지 깔끔'],
  [70, '좋아요! 조금만 더'],
  [50, '괜찮아요, 약한 소절만 잡아 봐요'],
  [0, '연습하면 금방 올라요'],
]

function useCountUp(target: number | null, ms = 1400): number | null {
  const [value, setValue] = useState<number | null>(target === null ? null : 0)
  useEffect(() => {
    if (target === null) return
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : ms
    const started = performance.now()
    let id = requestAnimationFrame(function tick() {
      const p = Math.min(1, (performance.now() - started) / duration)
      setValue(Math.round(target * (1 - Math.pow(1 - p, 3))))
      if (p < 1) id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [target, ms])
  return value
}

export function ScoreView({
  screen,
  profile,
  hasNext,
  onClose,
  onPractice,
  onLesson,
}: {
  screen: ScoreScreen
  profile: { nickname: string }
  hasNext: boolean
  onClose: () => void
  onPractice: (phrase: number) => void
  onLesson: (id: string, phrase: number) => void
}) {
  const song = songOf(screen.songId)!
  const board = useScores(song.id, screen.rank?.id ?? 0)
  const shown = useCountUp(screen.score)
  const [left, setLeft] = useState(SCORE_SECONDS)
  const [held, setHeld] = useState(false)
  const weak = screen.phrases
    .map((score, index) => ({ score, index }))
    .filter((row): row is { score: number; index: number } => row.score !== null)
    .sort((a, b) => a.score - b.score)
    .slice(0, 2)
  const word = screen.score === null ? '부른 소리가 없어 점수를 매기지 않았어요' : (SCORE_WORDS.find(([min]) => (screen.score ?? 0) >= min)?.[1] ?? '')
  useEffect(() => {
    if (held) return
    if (left <= 0) {
      onClose()
      return
    }
    const timer = window.setTimeout(() => setLeft((n) => n - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [left, held, onClose])
  return (
    <main className="kq-score" onPointerDown={() => setHeld(true)}>
      {(screen.score ?? 0) >= 70 && <Confetti />}
      <section className="kq-score__main">
        <p className="kq-score__song">
          <span className="kq-pill kq-pill--num">{songNumber(song.id)}</span> {song.title}
        </p>
        <p className="kq-score__num" data-high={(screen.score ?? 0) >= 85 || undefined}>
          {shown ?? '–'}
          <small>점</small>
        </p>
        <p className="kq-score__label">{word}</p>
        {screen.rank && (
          <p className="kq-score__rank">
            {profile.nickname} 님 · 전국 <b>{screen.rank.rank}위</b> / {screen.rank.total}명
          </p>
        )}
        <div className="kq-row">
          <button type="button" className="kq-btn kq-btn--primary kq-btn--big" onClick={onClose}>
            {hasNext ? '다음 곡' : '선곡 화면'}
            {!held && ` (${left})`}
          </button>
        </div>
      </section>
      <section className="kq-glass">
        <h2 className="kq-h">다시 연습하면 좋은 소절</h2>
        {weak.length === 0 ? (
          <p className="kq-muted">채점된 소절이 없어요.</p>
        ) : (
          <ol className="kq-weak">
            {weak.map(({ score, index }) => {
              const phrase = song.phrases[index]
              const tags = phraseSkills(song, phrase)
              return (
                <li key={phrase.id}>
                  <p className="kq-weak__line">
                    <span className="kq-weak__score">{score}</span>
                    <b>{phrase.text}</b>
                  </p>
                  <div className="kq-row">
                    <button type="button" className="kq-btn kq-btn--small kq-btn--primary" onClick={() => onPractice(index)}>
                      이 소절 3번 연습
                    </button>
                    {lessonsFor(tags, 2).map((id) => (
                      <button key={id} type="button" className="kq-btn kq-btn--small" onClick={() => onLesson(id, index)}>
                        ▶ {lessonById(id)?.title}
                      </button>
                    ))}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </section>
      <section className="kq-glass">
        <h2 className="kq-h">이 곡 전국 순위</h2>
        <RankList board={board} highlight={screen.score ?? undefined} />
      </section>
    </main>
  )
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: (i * 37) % 100,
        delay: ((i * 53) % 100) / 60,
        hue: [190, 330, 45, 280, 150][i % 5],
        drift: ((i * 29) % 40) - 20,
        size: 6 + ((i * 7) % 8),
      })),
    [],
  )
  return (
    <div className="kq-confetti" aria-hidden="true">
      {pieces.map((piece, i) => (
        <i
          key={i}
          style={{
            left: `${piece.left}%`,
            animationDelay: `${piece.delay}s`,
            background: `hsl(${piece.hue} 95% 62%)`,
            width: piece.size,
            height: piece.size * 0.45,
            ['--drift' as string]: `${piece.drift}vw`,
          }}
        />
      ))}
    </div>
  )
}


import qrcode from 'qrcode-generator'
import { useMemo, useState } from 'react'
import { formatTranspose } from '../sing/viewModes'
import { api, likedTips, rememberLike, type ScoreBoard, type Tip } from './api'
import { SKILL_LABELS, type SkillTag } from './coaching'
import type { Lesson } from './lessons'

export function QrCode({ text, size = 168 }: { text: string; size?: number }) {
  const svg = useMemo(() => {
    const code = qrcode(0, 'M')
    code.addData(text)
    code.make()
    return code.createSvgTag({ cellSize: 4, margin: 2, scalable: true })
  }, [text])
  return <div className="kq-qr" style={{ width: size, height: size }} aria-label="리모컨 연결 QR 코드" dangerouslySetInnerHTML={{ __html: svg }} />
}

export function KeyBadge({ transpose, rate }: { transpose: number; rate: number }) {
  if (transpose === 0 && rate === 1) return null
  return (
    <span className="kq-badge">
      {transpose !== 0 && `키 ${formatTranspose(transpose)}`}
      {transpose !== 0 && rate !== 1 && ' · '}
      {rate !== 1 && `템포 ${Math.round(rate * 100)}%`}
    </span>
  )
}

export function Keypad({ onDigit, onBack, onEnter, enterLabel = '예약' }: { onDigit: (d: string) => void; onBack: () => void; onEnter: () => void; enterLabel?: string }) {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
  return (
    <div className="kq-keypad" role="group" aria-label="곡 번호 입력">
      {keys.map((key) => (
        <button key={key} type="button" onClick={() => onDigit(key)}>
          {key}
        </button>
      ))}
      <button type="button" className="kq-keypad__soft" onClick={onBack} aria-label="한 자리 지우기">
        지우기
      </button>
      <button type="button" onClick={() => onDigit('0')}>
        0
      </button>
      <button type="button" className="kq-keypad__enter" onClick={onEnter}>
        {enterLabel}
      </button>
    </div>
  )
}

export function SkillChips({ tags, onPick }: { tags: { tag: SkillTag; count?: number }[]; onPick?: (tag: SkillTag) => void }) {
  if (tags.length === 0) return null
  return (
    <ul className="kq-chips">
      {tags.map(({ tag, count }) => (
        <li key={tag}>
          {onPick ? (
            <button type="button" onClick={() => onPick(tag)}>
              {SKILL_LABELS[tag]}
              {count !== undefined && <span>{count}</span>}
            </button>
          ) : (
            <span className="kq-chip">
              {SKILL_LABELS[tag]}
              {count !== undefined && <span>{count}</span>}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

export function LessonCard({ lesson, onOpen }: { lesson: Lesson; onOpen: () => void }) {
  return (
    <button type="button" className="kq-lesson" onClick={onOpen}>
      <span className="kq-lesson__kind">{lesson.kind}</span>
      <span className="kq-lesson__title">{lesson.title}</span>
      <span className="kq-lesson__sum">{lesson.summary}</span>
      <span className="kq-lesson__state">{lesson.videoUrl ? '영상 보기' : '따라 하기'}</span>
    </button>
  )
}

function youtubeEmbed(url: string): string | null {
  const match = url.match(/(?:youtu\.be\/|v=|embed\/)([\w-]{11})/)
  return match ? `https://www.youtube-nocookie.com/embed/${match[1]}` : null
}

export function LessonView({ lesson, onClose, onPractice, practiceLabel }: { lesson: Lesson; onClose: () => void; onPractice?: () => void; practiceLabel?: string }) {
  const embed = lesson.videoUrl ? youtubeEmbed(lesson.videoUrl) : null
  return (
    <div className="kq-modal" role="dialog" aria-modal="true" aria-label={`${lesson.title} 강의`}>
      <div className="kq-modal__body kq-lessonview">
        <header>
          <p className="kq-eyebrow">{lesson.kind} 강의</p>
          <h2>{lesson.title}</h2>
          <p className="kq-muted">{lesson.summary}</p>
        </header>
        <div className="kq-lessonview__media">
          {embed ? (
            <iframe src={embed} title={lesson.title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
          ) : lesson.videoUrl ? (
            <video src={lesson.videoUrl} controls autoPlay />
          ) : (
            <div className="kq-lessonview__empty">영상 준비 중</div>
          )}
        </div>
        <ol className="kq-steps">
          {lesson.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="kq-muted kq-small">목이 아프거나 따끔하면 바로 멈추고 쉬세요.</p>
        <footer className="kq-row">
          {onPractice && (
            <button type="button" className="kq-btn kq-btn--primary" onClick={onPractice}>
              {practiceLabel ?? '이 구간 연습'}
            </button>
          )}
          <button type="button" className="kq-btn" onClick={onClose}>
            닫기
          </button>
        </footer>
      </div>
    </div>
  )
}

export function RankList({ board, highlight }: { board: ScoreBoard | null; highlight?: number }) {
  if (!board || board.total === 0) return <p className="kq-muted">아직 이 곡의 점수가 없어요. 첫 기록을 남겨 보세요.</p>
  return (
    <ol className="kq-rank">
      {board.top.map((row, index) => (
        <li key={`${row.at}-${index}`} className={row.score === highlight ? 'is-me' : undefined}>
          <span className="kq-rank__no">{index + 1}</span>
          <span className="kq-rank__name">
            {row.nickname}
            {row.region && <small>{row.region}</small>}
          </span>
          <span className="kq-rank__score">{row.score}</span>
        </li>
      ))}
    </ol>
  )
}

export function TipList({ tips, phraseText, onLiked, limit }: { tips: Tip[]; phraseText?: (index: number) => string; onLiked?: (tip: Tip) => void; limit?: number }) {
  const [liked, setLiked] = useState(likedTips)
  if (tips.length === 0) return <p className="kq-muted">아직 꿀팁이 없어요. 리모컨에서 첫 꿀팁을 남겨 보세요.</p>
  const like = (tip: Tip) => {
    if (liked.has(tip.id)) return
    api
      .likeTip(tip.id)
      .then(({ likes }) => {
        rememberLike(tip.id)
        setLiked(likedTips())
        onLiked?.({ ...tip, likes })
      })
      .catch(() => {})
  }
  return (
    <ul className="kq-tips">
      {tips.slice(0, limit).map((tip) => (
        <li key={tip.id}>
          <p className="kq-tips__body">{tip.body}</p>
          <p className="kq-tips__meta">
            <span>
              {tip.nickname}
              {tip.region && ` · ${tip.region}`}
              {tip.phrase !== null && phraseText && ` · ${phraseText(tip.phrase)}`}
            </span>
            <button type="button" onClick={() => like(tip)} aria-pressed={liked.has(tip.id)} disabled={liked.has(tip.id)}>
              도움돼요 {tip.likes}
            </button>
          </p>
        </li>
      ))}
    </ul>
  )
}


import { useEffect, useMemo, useRef, useState } from 'react'
import { Segmented } from './Controls'
import { Icon } from './Icon'
import {
  COUNT_IN_OPTIONS,
  DEFAULT_COUNT_IN,
  DEFAULT_REPEAT,
  LOOP_RATE_OPTIONS,
  REPEAT_OPTIONS,
  formatDelta,
  formatRepeat,
  loopLabel,
  phrasesWithin,
  toggleSelection,
} from './loopUtils'
import { phraseIndexAt } from './lyrics'
import type { HudState, LoopRound, SingSession } from './session'
import { Sheet } from './Sheet'
import { formatRate, formatTime } from './viewModes'

interface LoopPanelProps {
  session: SingSession
  hud: HudState
  onClose: () => void
}

/** 구간 반복 창: 소절(또는 이어진 여러 소절, 구간)과 반복 횟수·카운트인·속도를 고른다. */
export function LoopPanel({ session, hud, onClose }: LoopPanelProps) {
  const { song } = session
  const [selection, setSelection] = useState<[number, number]>(() => {
    const current = hud.loop && phrasesWithin(song, hud.loop.start, hud.loop.end)
    if (current) return current
    const index = Math.min(song.phrases.length - 1, phraseIndexAt(song.phrases, session.engine.transport.now()))
    return [index, index]
  })
  const [repeat, setRepeat] = useState<number | null>(hud.loop ? hud.loop.repeat : DEFAULT_REPEAT)
  const [countIn, setCountIn] = useState(hud.loop ? hud.loop.countInBeats : DEFAULT_COUNT_IN)
  const [rate, setRate] = useState(LOOP_RATE_OPTIONS.includes(hud.rate) ? hud.rate : 1)
  const scores = useMemo(() => session.phraseScores(), [session])
  const listRef = useRef<HTMLOListElement>(null)

  // 창을 열면 고른 소절이 목록에 보이게 한다
  useEffect(() => {
    listRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [])

  const [from, to] = selection
  const label = loopLabel(song, from, to)
  const sections = song.sections
    .map((section) => ({ section, range: phrasesWithin(song, section.start, section.end) }))
    .filter((entry): entry is { section: (typeof song.sections)[number]; range: [number, number] } => entry.range !== null)

  const start = () => {
    session.setRate(rate)
    session.startLoop({
      start: song.phrases[from].start,
      end: song.phrases[to].end,
      label,
      countInBeats: countIn,
      repeat,
    })
    onClose()
  }

  return (
    <Sheet title="구간 반복" onClose={onClose} className="sing-loop">
      <div className="sing-sheet__body">
        <div className="sing-chips" role="group" aria-label="구간으로 고르기">
          {sections.map(({ section, range }) => (
            <button
              key={section.id}
              type="button"
              className="sing-chip"
              aria-pressed={range[0] === from && range[1] === to}
              onClick={() => setSelection(range)}
            >
              {section.label} 전체
            </button>
          ))}
        </div>

        <ol className="sing-phrases" aria-label="소절" ref={listRef}>
          {song.phrases.map((phrase, index) => {
            const score = scores[index]
            return (
              <li key={phrase.id}>
                <button
                  type="button"
                  className="sing-phrase"
                  aria-pressed={index >= from && index <= to}
                  onClick={() => setSelection(toggleSelection(selection, index))}
                >
                  <span>{index + 1}</span>
                  <span className="sing-phrase__text">{phrase.text}</span>
                  <span>{score === null ? formatTime(phrase.start) : `${Math.round(score)}점`}</span>
                </button>
              </li>
            )
          })}
        </ol>

        <Segmented
          label="반복 횟수"
          showLabel
          value={repeat}
          onChange={setRepeat}
          options={REPEAT_OPTIONS.map((value) => ({ value, label: formatRepeat(value) }))}
        />
        <Segmented
          label="카운트인"
          showLabel
          value={countIn}
          onChange={setCountIn}
          options={COUNT_IN_OPTIONS.map((value) => ({ value, label: value === 0 ? '없음' : `${value}박` }))}
        />
        <Segmented
          label="속도"
          showLabel
          value={rate}
          onChange={setRate}
          options={LOOP_RATE_OPTIONS.map((value) => ({ value, label: formatRate(value) }))}
        />
      </div>

      <button type="button" className="sing-button sing-button--primary sing-sheet__main" onClick={start}>
        {label} 반복 시작
      </button>
    </Sheet>
  )
}

/** 회차별 점수와 1회차 대비 변화. compact는 구간 반복 중의 줄에 넣는 한 줄짜리(막대 없음). */
export function RoundList({ rounds, compact }: { rounds: LoopRound[]; compact?: boolean }) {
  if (rounds.length === 0) return null
  const first = rounds[0].score
  return (
    <ol className={compact ? 'sing-rounds sing-rounds--compact' : 'sing-rounds'} aria-label="회차별 점수">
      {rounds.map((entry) => {
        const delta = Math.round(entry.score) - Math.round(first)
        return (
          <li key={entry.round} className="sing-round">
            <span className="sing-round__name">{entry.round}회차</span>
            {!compact && (
              <span className="sing-round__bar" aria-hidden="true">
                <i style={{ transform: `scaleX(${entry.score / 100})` }} />
              </span>
            )}
            <span className="sing-round__score">{Math.round(entry.score)}점</span>
            <span className="sing-round__delta">
              {entry.round === 1 ? (
                '기준'
              ) : (
                <>
                  <span className="sing-visually-hidden">1회차 대비 </span>
                  {formatDelta(delta)}
                </>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

interface LoopStatusProps {
  hud: HudState
  onChange: () => void
  onClear: () => void
}

/** 구간 반복 중 가사 위에 뜨는 줄. 내가 정한 반복 횟수("/ 3")는 띄우지 않는다(docs/design/DESIGN.md 2절). */
export function LoopStatus({ hud, onChange, onClear }: LoopStatusProps) {
  if (!hud.loop) return null
  return (
    <section className="sing-loopbar" aria-label="구간 반복 상태">
      <div className="sing-loopbar__title">
        <Icon name="repeat" />
        <strong>{hud.loop.label}</strong>
        <span className="sing-loopbar__round">{hud.loopRound}회차</span>
        <span className="sing-loopbar__actions">
          <button type="button" className="sing-button sing-button--small" onClick={onChange}>
            구간 바꾸기
          </button>
          <button type="button" className="sing-button sing-button--small" onClick={onClear}>
            반복 풀기
          </button>
        </span>
      </div>
      <RoundList rounds={hud.loopRounds.slice(-4)} compact />
    </section>
  )
}

interface LoopDoneProps {
  hud: HudState
  onReplay: () => void
  onContinue: () => void
  onChange: () => void
  onResult: () => void
}

/** 정해진 횟수를 다 돈 뒤의 회차 비교. 1회차보다 얼마나 올랐는지를 큰 숫자로 보여 준다. */
export function LoopDone({ hud, onReplay, onContinue, onChange, onResult }: LoopDoneProps) {
  const replayRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    replayRef.current?.focus()
  }, [])
  if (!hud.loop) return null
  const rounds = hud.loopRounds
  const change = rounds.length > 1 ? Math.round(rounds[rounds.length - 1].score) - Math.round(rounds[0].score) : 0
  return (
    <Sheet title={`${hud.loop.label} 반복 끝`} className="sing-loopdone">
      <div className="sing-sheet__body">
        {rounds.length > 1 ? (
          <p className="sing-loopdone__big">
            <span>1회차보다</span>
            <b>
              {formatDelta(change)}
              <small>점</small>
            </b>
          </p>
        ) : (
          <p className="sing-loopdone__big">
            <span>한 번 불렀습니다</span>
          </p>
        )}
        <RoundList rounds={rounds} />
      </div>
      <button type="button" className="sing-button sing-button--primary sing-sheet__main" onClick={onReplay} ref={replayRef}>
        다시 반복
      </button>
      <div className="sing-loopdone__acts">
        <button type="button" className="sing-button sing-button--small" onClick={onContinue}>
          이어 부르기
        </button>
        <button type="button" className="sing-button sing-button--small" onClick={onChange}>
          구간 바꾸기
        </button>
        <button type="button" className="sing-button sing-button--small" onClick={onResult}>
          결과 보기
        </button>
      </div>
    </Sheet>
  )
}

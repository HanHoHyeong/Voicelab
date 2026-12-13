import { useEffect, useMemo, useRef } from 'react'
import { midiToNoteName, songPitchRange } from '../../core/music'
import { IS_BOOTH } from '../../device'
import type { Recording } from '../camera/recorder'
import { RecordingRow } from '../camera/RecordingRow'
import { rangeText } from '../range/format'
import { SongMap } from './SongMap'
import { GRADES, TECHNIQUES, type ScoreSummary } from './judge'
import type { SingSession } from './session'
import { GRADE_LABELS, TECHNIQUE_LABELS } from './viewModes'

interface ResultScreenProps {
  session: SingSession
  onRetry: () => void
  /** 이 소절만 구간 반복으로 다시 연습 */
  onPractice: (phraseIndex: number) => void
  onExit: () => void
  /** 노래하면서 녹화한 영상. 없으면 null. */
  recording: Recording | null
  onDiscardRecording: () => void
}

interface Category {
  label: string
  /** 0~100. 해당 노트가 없으면 null. */
  value: number | null
}

/** 항목별 점수는 이름, 막대, 점수만 둔다(막대 아래 설명은 시안에서 뺐다. docs/design/DESIGN.md 2절) */
function categories(summary: ScoreSummary): Category[] {
  return [
    { label: '음정/박자', value: summary.pitchTiming },
    ...TECHNIQUES.map((name) => ({ label: TECHNIQUE_LABELS[name], value: summary.techniques[name].score })),
    { label: '고음', value: summary.highNote },
  ]
}

/**
 * 결과 화면(10차 시안). 큰 점수 하나를 먼저 보여 주고 세부는 그 뒤에 둔다.
 * 폰은 한 줄로 쌓고, 넓은 화면은 왼쪽에 점수와 노트별 판정, 오른쪽에 항목별·소절별 점수를 둔다.
 * 부스는 버튼이 왼쪽 칸 맨 아래로 가고 녹화본은 오른쪽 칸 맨 아래에 둔다(부스 시안에는 녹화본 자리가 없다).
 * 녹화본 한 줄은 자세 카메라 화면과 같은 부품(camera/RecordingRow)이다.
 */
export function ResultScreen({ session, onRetry, onPractice, onExit, recording, onDiscardRecording }: ResultScreenProps) {
  const { song } = session
  const data = useMemo(
    () => ({
      summary: session.summary(),
      phraseScores: session.phraseScores(),
      sung: session.sungPitchRange(),
      transpose: session.getSnapshot().transpose,
      grades: session.results.map((result) => result?.grade ?? null),
    }),
    [session],
  )
  const headingRef = useRef<HTMLHeadingElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const weakestRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    headingRef.current?.focus()
    // 소절 목록만 따로 스크롤될 때(부스) 가장 낮은 소절이 목록 가운데에 오게 한다
    const list = listRef.current
    const row = weakestRef.current
    if (!list || !row || list.scrollHeight <= list.clientHeight) return
    const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    list.scrollTop += offset - (list.clientHeight - row.offsetHeight) / 2
  }, [])

  const { summary, phraseScores, sung, transpose, grades } = data
  const songRange = songPitchRange(song)
  const weakest = phraseScores.reduce<number | null>(
    (worst, score, index) => (score !== null && (worst === null || score < (phraseScores[worst] as number)) ? index : worst),
    null,
  )

  const actions = (
    <div className="sing-result__acts">
      <button type="button" className="sing-button sing-button--primary" onClick={onRetry}>
        다시 부르기
      </button>
      <button type="button" className="sing-button" onClick={onExit}>
        처음 화면
      </button>
    </div>
  )
  const recordingRow = recording && <RecordingRow recording={recording} onDiscard={onDiscardRecording} />

  return (
    <div className="sing-result">
      <div className="sing-result__main">
        <h1 id="sing-result-title" className="sing-result__title" ref={headingRef} tabIndex={-1}>
          {song.title}
        </h1>
        <p className="sing-result__big">
          {summary.judged === 0 ? '–' : Math.round(summary.total)}
          <small>점</small>
        </p>
        <dl className="sing-result__stats">
          <div>
            <dt>부른 최저음</dt>
            <dd>{sung ? midiToNoteName(sung.lowMidi) : '–'}</dd>
          </div>
          <div>
            <dt>부른 최고음</dt>
            <dd>{sung ? midiToNoteName(sung.highMidi) : '–'}</dd>
          </div>
          <div>
            <dt>곡 음역</dt>
            <dd>{rangeText(songRange.lowMidi + transpose, songRange.highMidi + transpose)}</dd>
          </div>
        </dl>
        {!IS_BOOTH && actions}
        {!IS_BOOTH && recordingRow}

        <section className="sing-result__map" aria-labelledby="sing-result-map">
          <h2 id="sing-result-map">노트별 판정</h2>
          <p className="sing-result__judge">
            {GRADES.map((grade) => (
              <span key={grade}>
                {GRADE_LABELS[grade]} <b>{summary.counts[grade]}</b>
              </span>
            ))}
          </p>
          <SongMap
            song={song}
            lowMidi={songRange.lowMidi + transpose - 1}
            highMidi={songRange.highMidi + transpose + 1}
            transpose={transpose}
            grades={grades}
            label="곡 전체에서 노트별로 받은 판정"
          />
        </section>
        {IS_BOOTH && actions}
      </div>

      <div className="sing-result__side">
        <section className="sing-result__bars" aria-labelledby="sing-result-bars">
          <h2 id="sing-result-bars">항목별 점수</h2>
          <ul className="sing-bars">
            {categories(summary).map((category) => (
              <li key={category.label} className="sing-bar" data-empty={category.value === null}>
                <span>{category.label}</span>
                <span className="sing-bar__track" aria-hidden="true">
                  <i style={{ transform: `scaleX(${(category.value ?? 0) / 100})` }} />
                </span>
                <span className="sing-bar__value">{category.value === null ? '–' : Math.round(category.value)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="sing-result__phrases" aria-labelledby="sing-result-phrases">
          <h2 id="sing-result-phrases">소절별 점수</h2>
          <ol className="sing-phrase-scores" ref={listRef}>
            {song.phrases.map((phrase, index) => {
              const score = phraseScores[index]
              const isWeakest = index === weakest
              return (
                <li key={phrase.id} ref={isWeakest ? weakestRef : undefined} data-weakest={isWeakest}>
                  <span className="sing-phrase-scores__number">{index + 1}</span>
                  <span className="sing-phrase-scores__text">{phrase.text}</span>
                  <span className="sing-bar__track" aria-hidden="true">
                    <i style={{ transform: `scaleX(${(score ?? 0) / 100})` }} />
                  </span>
                  <span className="sing-bar__value">{score === null ? '–' : Math.round(score)}</span>
                  {isWeakest && (
                    <span className="sing-phrase-scores__note">
                      <span>가장 낮은 소절</span>
                      <button type="button" className="sing-button sing-button--small" onClick={() => onPractice(index)}>
                        이 소절 다시 연습
                      </button>
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
        {IS_BOOTH && recordingRow}
      </div>
    </div>
  )
}

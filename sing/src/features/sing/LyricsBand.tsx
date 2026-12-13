import { useMemo, useRef, useState } from 'react'
import { countInTimes } from '../../core/music'
import { useFrame } from './hooks'
import { buildLyricLine, phraseIndexAt } from './lyrics'
import type { LoopSelection, SingSession } from './session'

interface LyricsBandProps {
  session: SingSession
  loop: LoopSelection | null
  /** 시작 카운트다운의 남은 수. 있으면 가사 줄 대신 큰 숫자와 곧 부를 줄을 보여 준다. */
  count: number | null
}

/**
 * 앞 소절, 지금 소절, 다음 소절. 지금 소절의 음절은 진행에 맞춰 왼쪽부터 글자색으로 채워진다.
 * 채움 정도는 매 프레임 CSS 변수로 직접 쓰고, React는 소절이나 카운트인 박이 바뀔 때만 다시 그린다.
 * 구간 반복의 카운트인도 시작 카운트다운처럼 큰 숫자로 보여 준다.
 */
export function LyricsBand({ session, loop, count }: LyricsBandProps) {
  const { song } = session
  const lines = useMemo(() => song.phrases.map((phrase) => buildLyricLine(phrase, song.notes)), [song])
  const [index, setIndex] = useState(0)
  const [beats, setBeats] = useState(0)
  const shown = useRef(0)
  const shownBeats = useRef(0)
  const lineRef = useRef<HTMLParagraphElement>(null)
  const written = useRef<number[]>([])

  useFrame(() => {
    const { transport } = session.engine
    const now = transport.now()
    const range = transport.getLoop()

    // 카운트인: 아직 치지 않은 클릭 수 + 지금 박. 박 격자에 맞춘 카운트인 시각을 그대로 센다.
    let nextBeats = 0
    if (range && transport.state === 'playing' && transport.isCountIn()) {
      const ahead = countInTimes(song, range.start, range.countInBeats ?? 0).filter((time) => time > now + 1e-6)
      nextBeats = ahead.length + 1
    }
    if (nextBeats !== shownBeats.current) {
      shownBeats.current = nextBeats
      setBeats(nextBeats)
    }

    // 카운트인 중에는 곧 부를 구간의 첫 소절을, 구간 끝에 멈춰 있을 때는 구간의 마지막 소절을 그대로 둔다
    const lookup = range ? Math.max(range.start, Math.min(now, range.end - 0.001)) : now
    const next = phraseIndexAt(song.phrases, lookup)
    if (next !== shown.current) {
      shown.current = next
      written.current = []
      setIndex(next)
      return
    }
    const line = lineRef.current
    if (!line || Number(line.dataset.index) !== next) return
    const syllables = line.querySelectorAll<HTMLElement>('[data-start]')
    syllables.forEach((element, i) => {
      const start = Number(element.dataset.start)
      const end = Number(element.dataset.end)
      const progress = Math.round(Math.max(0, Math.min(1, (now - start) / Math.max(0.01, end - start))) * 100)
      if (written.current[i] === progress) return
      written.current[i] = progress
      element.style.setProperty('--fill', `${progress}%`)
    })
  })

  const current = song.phrases[index]
  const shownCount = count ?? (beats > 0 ? beats : null)

  if (shownCount !== null) {
    return (
      <div className="sing-lines">
        <span className="sing-count" key={shownCount} role="timer" aria-live="assertive" aria-label={count === null ? `카운트인 ${shownCount}` : undefined}>
          {shownCount}
        </span>
        <p className="sing-lyrics__next">{current?.text ?? ' '}</p>
      </div>
    )
  }

  const tokens = lines[index] ?? []
  const previous = song.phrases[index - 1]
  let nextPhrase = song.phrases[index + 1]
  // 구간 반복 중 마지막 소절 다음에는 구간의 첫 소절로 돌아간다
  if (loop && (!nextPhrase || nextPhrase.start >= loop.end - 1e-6)) {
    nextPhrase = song.phrases.find((phrase) => phrase.start >= loop.start - 1e-6) ?? nextPhrase
  }

  return (
    <div className="sing-lines">
      <p className="sing-lyrics__prev">{previous?.text ?? ' '}</p>
      <p className="sing-lyrics__current" ref={lineRef} data-index={index} key={index} lang="ko">
        {tokens.length === 0
          ? ' '
          : tokens.map((token, i) =>
              token.noteIndex === null ? (
                <span key={i}> </span>
              ) : (
                <span key={i} className="sing-syllable" data-start={token.start} data-end={token.end}>
                  {token.text}
                </span>
              ),
            )}
      </p>
      <p className="sing-lyrics__next">{nextPhrase && current ? nextPhrase.text : ' '}</p>
    </div>
  )
}

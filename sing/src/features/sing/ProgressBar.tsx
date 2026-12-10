import { useRef } from 'react'
import { useFrame } from './hooks'
import type { LoopSelection, SingSession } from './session'
import { formatTime } from './viewModes'

interface ProgressBarProps {
  session: SingSession
  loop: LoopSelection | null
}

/**
 * 곡 진행 선과 시간. 구간 반복 중에는 반복 구간을 선 위의 테두리 칸으로 보여 준다.
 * 폰·컴퓨터는 선 아래 양 끝에 지난 시간과 전체 길이, 부스는 화면 맨 아래의 선과 오른쪽 위의 "1:27 / 4:32".
 */
export function ProgressBar({ session, loop }: ProgressBarProps) {
  const { song } = session
  const fillRef = useRef<HTMLDivElement>(null)
  const timeRef = useRef<HTMLElement>(null)
  const shownSecond = useRef(-1)
  const percent = (time: number) => `${(time / song.duration) * 100}%`

  useFrame(() => {
    const now = Math.max(0, Math.min(song.duration, session.engine.transport.now()))
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${now / song.duration})`
    const second = Math.floor(now)
    if (second !== shownSecond.current && timeRef.current) {
      shownSecond.current = second
      timeRef.current.textContent = formatTime(now)
    }
  })

  return (
    <div className="sing-progress">
      <div className="sing-progress__track">
        <div className="sing-progress__fill" ref={fillRef} />
        {loop && (
          <div
            className="sing-progress__loop"
            style={{ left: percent(loop.start), width: percent(loop.end - loop.start) }}
          />
        )}
      </div>
      <p className="sing-progress__time">
        <b ref={timeRef}>0:00</b>
        <span className="sing-progress__slash" aria-hidden="true">
          {' / '}
        </span>
        <span>
          <span className="sing-visually-hidden">전체 </span>
          {formatTime(song.duration)}
        </span>
      </p>
    </div>
  )
}

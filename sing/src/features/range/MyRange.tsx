import { midiToNoteName } from '../../core/music'
import type { VocalRange } from '../../core/types'
import { dateText, rangeText, spanText } from './format'
import type { RangeHistoryEntry, RangeHistorySource } from './history'
import RangeKeyboard from './RangeKeyboard'

interface Props {
  range: VocalRange
  /** 오래된 것부터 */
  history: RangeHistoryEntry[]
  onRetest: () => void
  onEdit: () => void
}

const SOURCE_TEXT: Record<RangeHistorySource, string> = {
  test: '측정',
  adjusted: '측정 후 수정',
  manual: '직접 입력',
}

const HISTORY_SHOWN = 5

function signed(value: number): string {
  return value > 0 ? `+${value}` : `−${-value}`
}

/** 바로 앞 기록과 비교한 변화 */
function changeText(entry: RangeHistoryEntry, previous: RangeHistoryEntry | undefined): string {
  if (!previous) return '첫 기록'
  const parts: string[] = []
  // 저음은 내려갈수록 음역이 넓어진 것이다.
  if (entry.lowMidi !== previous.lowMidi) parts.push(`저음 ${signed(entry.lowMidi - previous.lowMidi)}`)
  if (entry.highMidi !== previous.highMidi) parts.push(`고음 ${signed(entry.highMidi - previous.highMidi)}`)
  return parts.length > 0 ? parts.join(', ') : '변화 없음'
}

/**
 * 내 음역(10차 시안): 저장된 음역을 큰 글자와 건반으로 보여 주고, 다시 측정·직접 수정과 음역 변화 기록을 둔다.
 * 키 추천은 노래하기의 준비 화면으로 옮겼다.
 */
export default function MyRange({ range, history, onRetest, onEdit }: Props) {
  const hasFalsetto = range.falsettoHighMidi !== undefined && range.falsettoHighMidi > range.highMidi
  const sub = [
    hasFalsetto ? `가성 ${midiToNoteName(range.falsettoHighMidi!)}까지` : null,
    `지금 음역 폭 ${spanText(range.lowMidi, range.highMidi)}`,
  ]
    .filter(Boolean)
    .join(' · ')
  const recent = history
    .map((entry, index) => ({ entry, previous: history[index - 1] }))
    .slice(-HISTORY_SHOWN)
    .reverse()

  return (
    <section className="range-page range-mine" aria-labelledby="range-mine-title">
      <div className="range-mine__main">
        <h1 id="range-mine-title" className="range-label">
          내 음역
        </h1>
        <p className="range-hero">{rangeText(range.lowMidi, range.highMidi)}</p>
        <p className="range-sub">{sub}</p>
        <RangeKeyboard lowMidi={range.lowMidi} highMidi={range.highMidi} falsettoHighMidi={range.falsettoHighMidi} />
        <div className="range-buttons">
          <button type="button" className="range-btn range-btn--small" onClick={onRetest}>
            다시 측정
          </button>
          <button type="button" className="range-btn range-btn--small" onClick={onEdit}>
            직접 수정
          </button>
        </div>
      </div>

      {recent.length > 0 && (
        <section className="range-mine__history" aria-labelledby="range-history-title">
          <h2 id="range-history-title" className="range-heading">
            음역 변화 기록
          </h2>
          <ul className="range-history">
            {recent.map(({ entry, previous }) => (
              <li key={entry.measuredAt}>
                <b>
                  {rangeText(entry.lowMidi, entry.highMidi)}
                  {entry.falsettoHighMidi !== undefined ? `, 가성 ${midiToNoteName(entry.falsettoHighMidi)}` : ''}
                </b>
                <span>{dateText(entry.measuredAt)}</span>
                <span>{changeText(entry, previous)}</span>
                <span>{SOURCE_TEXT[entry.source] ?? '측정'}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}

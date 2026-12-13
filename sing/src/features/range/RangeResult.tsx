import { useState } from 'react'
import type { VocalRange } from '../../core/types'
import { spanText } from './format'
import type { RangeHistorySource } from './history'
import NoteStepper from './NoteStepper'
import RangeKeyboard from './RangeKeyboard'

export interface RangeDraft {
  lowMidi: number
  highMidi: number
  falsettoHighMidi?: number
}

/** 손으로 고칠 수 있는 범위(MIDI) */
const MIN_MIDI = 24
const MAX_MIDI = 96

interface Props {
  initial: RangeDraft
  /** 방금 측정한 값인지. 아니면 저장된 값을 직접 고치는 중이다. */
  fromTest: boolean
  /** "들어보기": 이 음을 기준음으로 들려준다 */
  onPreview: (midi: number) => void
  onSave: (range: VocalRange, source: RangeHistorySource) => void
  onRetest: () => void
  onCancel?: () => void
}

function sameDraft(a: RangeDraft, b: RangeDraft): boolean {
  return a.lowMidi === b.lowMidi && a.highMidi === b.highMidi && a.falsettoHighMidi === b.falsettoHighMidi
}

/** 측정 결과(또는 직접 수정)를 건반과 음이름으로 보여 주고, 반음씩 고쳐서 저장한다(10차 시안) */
export default function RangeResult({ initial, fromTest, onPreview, onSave, onRetest, onCancel }: Props) {
  const [draft, setDraft] = useState<RangeDraft>(initial)

  function shiftLow(delta: number) {
    setDraft((prev) => ({ ...prev, lowMidi: Math.min(prev.highMidi - 1, Math.max(MIN_MIDI, prev.lowMidi + delta)) }))
  }

  function shiftHigh(delta: number) {
    setDraft((prev) => {
      const highMidi = Math.min(MAX_MIDI, Math.max(prev.lowMidi + 1, prev.highMidi + delta))
      // 가성 최고음은 진성 최고음보다 낮을 수 없다.
      const falsettoHighMidi =
        prev.falsettoHighMidi === undefined ? undefined : Math.max(highMidi, prev.falsettoHighMidi)
      return { ...prev, highMidi, falsettoHighMidi }
    })
  }

  function shiftFalsetto(delta: number) {
    setDraft((prev) => ({
      ...prev,
      falsettoHighMidi: Math.min(MAX_MIDI, Math.max(prev.highMidi, (prev.falsettoHighMidi ?? prev.highMidi) + delta)),
    }))
  }

  function save() {
    const range: VocalRange = {
      lowMidi: draft.lowMidi,
      highMidi: draft.highMidi,
      ...(draft.falsettoHighMidi !== undefined ? { falsettoHighMidi: draft.falsettoHighMidi } : {}),
      measuredAt: new Date().toISOString(),
    }
    const source: RangeHistorySource = !fromTest ? 'manual' : sameDraft(draft, initial) ? 'test' : 'adjusted'
    onSave(range, source)
  }

  const fields: { key: string; label: string; midi: number; shift: (delta: number) => void }[] = [
    { key: 'low', label: '편한 최저음', midi: draft.lowMidi, shift: shiftLow },
    { key: 'high', label: '진성 최고음', midi: draft.highMidi, shift: shiftHigh },
  ]

  return (
    <>
      <h2 className="range-title">{fromTest ? '측정 결과' : '음역 직접 수정'}</h2>
      <p className="range-sub">
        음역 폭 {spanText(draft.lowMidi, draft.highMidi)}
        {draft.falsettoHighMidi !== undefined && draft.falsettoHighMidi > draft.highMidi
          ? `, 가성까지 ${spanText(draft.lowMidi, draft.falsettoHighMidi)}`
          : ''}
      </p>

      <RangeKeyboard lowMidi={draft.lowMidi} highMidi={draft.highMidi} falsettoHighMidi={draft.falsettoHighMidi} />

      <div className="range-fields">
        {fields.map((field) => (
          <div key={field.key} className="range-field">
            <span className="range-label">{field.label}</span>
            <div className="range-field__row">
              <NoteStepper label={field.label} midi={field.midi} onShift={field.shift} />
              <span className="range-buttons">
                <button type="button" className="range-btn range-btn--small" onClick={() => onPreview(field.midi)}>
                  들어보기
                </button>
              </span>
            </div>
          </div>
        ))}

        <div className="range-field">
          <span className="range-label">가성 최고음(선택)</span>
          <div className="range-field__row">
            {draft.falsettoHighMidi === undefined ? (
              <>
                <span className="range-field__empty">측정 안 함</span>
                <span className="range-buttons">
                  <button type="button" className="range-btn range-btn--small" onClick={() => shiftFalsetto(0)}>
                    직접 넣기
                  </button>
                </span>
              </>
            ) : (
              <>
                <NoteStepper label="가성 최고음" midi={draft.falsettoHighMidi} onShift={shiftFalsetto} />
                <span className="range-buttons">
                  <button type="button" className="range-btn range-btn--small" onClick={() => onPreview(draft.falsettoHighMidi!)}>
                    들어보기
                  </button>
                  <button
                    type="button"
                    className="range-btn range-btn--small"
                    onClick={() => setDraft((prev) => ({ lowMidi: prev.lowMidi, highMidi: prev.highMidi }))}
                  >
                    지우기
                  </button>
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="range-actions">
        <button type="button" className="range-btn range-btn--primary" onClick={save}>
          저장
        </button>
        <button type="button" className="range-btn" onClick={onRetest}>
          {fromTest ? '처음부터 다시 측정' : '테스트로 측정하기'}
        </button>
        {onCancel && (
          <button type="button" className="range-btn" onClick={onCancel}>
            취소
          </button>
        )}
      </div>
    </>
  )
}

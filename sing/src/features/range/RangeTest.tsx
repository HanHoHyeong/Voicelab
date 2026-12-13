import { useEffect, useRef, useState } from 'react'
import { midiToNoteName } from '../../core/music'
import type { VocalRange } from '../../core/types'
import type { RangeHistorySource } from './history'
import MeasureStage from './MeasureStage'
import type { StageKind } from './MeasureStage'
import NoteStepper from './NoteStepper'
import { createRangePitchInput, mockLimitsFromParams, readUrlParams } from './pitchInput'
import type { RangePitchInput } from './pitchInput'
import RangeKeyboard from './RangeKeyboard'
import RangeResult from './RangeResult'
import { ReferenceTone } from './referenceTone'

type Step = 'guide' | 'low' | 'lowDone' | 'high' | 'highDone' | 'falsetto' | 'falsettoDone' | 'result'

const STEPS: { label: string; steps: Step[] }[] = [
  { label: '안내', steps: ['guide'] },
  { label: '저음', steps: ['low', 'lowDone'] },
  { label: '고음', steps: ['high', 'highDone'] },
  { label: '가성(선택)', steps: ['falsetto', 'falsettoDone'] },
  { label: '결과', steps: ['result'] },
]

/** 시작음 빠른 선택 */
const START_PRESETS = [
  { label: '낮은 목소리', midi: 48 },
  { label: '높은 목소리', midi: 57 },
]
const START_MIN = 40
const START_MAX = 67
const PREVIEW_MS = 900
/** 가성 측정은 진성 최고음보다 조금 아래에서 시작한다 */
const FALSETTO_START_BELOW = 2

interface Io {
  tone: ReferenceTone
  input: RangePitchInput
}

interface Props {
  /** 이미 저장된 음역대(시작음을 정하는 데 쓴다) */
  savedRange: VocalRange | null
  onSave: (range: VocalRange, source: RangeHistorySource) => void
  onCancel: () => void
}

function defaultStart(saved: VocalRange | null): number {
  if (!saved) return START_PRESETS[0].midi
  const comfortable = Math.round(saved.lowMidi + (saved.highMidi - saved.lowMidi) / 3)
  return Math.min(START_MAX, Math.max(START_MIN, comfortable))
}

/** 음역 테스트: 안내 → 저음 → 고음 → (선택) 가성 → 결과. 화면은 10차 시안을 따르고 설명 문장은 두지 않는다 */
export default function RangeTest({ savedRange, onSave, onCancel }: Props) {
  /** 기준음과 마이크 입력. 사용자가 처음 버튼을 누를 때 만든다(소리와 마이크는 사용자 동작 뒤에만 쓸 수 있다). */
  const [io, setIo] = useState<Io | null>(null)
  const ioRef = useRef<Io | null>(null)
  const [mock] = useState(() => mockLimitsFromParams(readUrlParams(window.location.search, window.location.hash)) !== null)
  const [step, setStep] = useState<Step>('guide')
  const [startMidi, setStartMidi] = useState(() => defaultStart(savedRange))
  const [low, setLow] = useState<number | null>(null)
  const [high, setHigh] = useState<number | null>(null)
  const [falsetto, setFalsetto] = useState<number | null>(null)
  /** 같은 단계를 다시 측정할 때 화면을 새로 시작시키는 값 */
  const [run, setRun] = useState(0)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      ioRef.current?.input.dispose()
      ioRef.current?.tone.dispose()
      ioRef.current = null
    }
  }, [])

  function ensureIo(): Io {
    if (!ioRef.current) {
      const tone = new ReferenceTone()
      ioRef.current = { tone, input: createRangePitchInput(tone) }
      setIo(ioRef.current)
    }
    return ioRef.current
  }

  function measure(kind: StageKind) {
    setRun((value) => value + 1)
    setStep(kind)
  }

  async function begin() {
    const { tone, input } = ensureIo()
    setError(null)
    setStarting(true)
    tone.unlock()
    try {
      await input.source.start()
      setLow(null)
      setHigh(null)
      setFalsetto(null)
      measure('low')
    } catch {
      setError('마이크를 쓸 수 없어요')
    } finally {
      setStarting(false)
    }
  }

  function preview(midi: number) {
    ensureIo().tone.play({ midi, voice: 'chest', durationMs: PREVIEW_MS })
  }

  function showResult() {
    io?.input.source.stop()
    setStep('result')
  }

  function backToGuide() {
    io?.tone.stop()
    setStep('guide')
  }

  const activeIndex = STEPS.findIndex((entry) => entry.steps.includes(step))

  return (
    <section className="range-page range-test">
      <ol className="range-steps" aria-label="진행 단계">
        {STEPS.map((entry, index) => (
          <li
            key={entry.label}
            className={index === activeIndex ? 'is-active' : index < activeIndex ? 'is-done' : undefined}
            aria-current={index === activeIndex ? 'step' : undefined}
          >
            {entry.label}
          </li>
        ))}
      </ol>

      {step === 'guide' && (
        <>
          <h2 className="range-title">음역 테스트</h2>
          <ul className="range-checklist">
            <li>이어폰을 써 주세요.</li>
            <li>조용한 곳에서 해 주세요.</li>
            <li>무리하지 마세요.</li>
          </ul>

          <div className="range-line">
            <span className="range-label">시작음</span>
            <span className="range-seg">
              {START_PRESETS.map((preset) => (
                <button
                  key={preset.midi}
                  type="button"
                  className="range-btn"
                  aria-pressed={startMidi === preset.midi}
                  onClick={() => setStartMidi(preset.midi)}
                >
                  {preset.label} <span className="range-btn__sub">{midiToNoteName(preset.midi)}</span>
                </button>
              ))}
            </span>
          </div>
          <div className="range-line">
            <NoteStepper
              label="시작음"
              midi={startMidi}
              onShift={(delta) => setStartMidi((midi) => Math.min(START_MAX, Math.max(START_MIN, midi + delta)))}
            />
            <button type="button" className="range-btn range-btn--small" onClick={() => preview(startMidi)}>
              들어보기
            </button>
          </div>
          <RangeKeyboard targetMidi={startMidi} />

          {mock && <p className="range-note">마이크 대신 테스트용 가짜 목소리로 진행합니다(pitch=mock).</p>}
          {error && (
            <p className="range-warning" role="alert">
              {error}
            </p>
          )}

          <div className="range-actions">
            <button type="button" className="range-btn range-btn--primary" disabled={starting} onClick={() => void begin()}>
              측정 시작
            </button>
            <button type="button" className="range-btn" onClick={onCancel}>
              돌아가기
            </button>
          </div>
        </>
      )}

      {io && step === 'low' && (
        <MeasureStage
          key={run}
          kind="low"
          startMidi={startMidi}
          measured={{ lowMidi: null, highMidi: null }}
          tone={io.tone}
          source={io.input.source}
          onDone={(limit) => {
            setLow(limit)
            setStep('lowDone')
          }}
          onCancel={backToGuide}
        />
      )}

      {step === 'lowDone' &&
        (low === null ? (
          <>
            <div className="range-empty__body">
              <h2 className="range-headline range-headline--warn">따라 부른 소리를 듣지 못했어요</h2>
            </div>
            <div className="range-actions">
              <button type="button" className="range-btn range-btn--primary" onClick={() => measure('low')}>
                다시 시도
              </button>
              <button type="button" className="range-btn" onClick={backToGuide}>
                시작음 바꾸기
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="range-label range-found">편한 최저음</h2>
            <p className="range-big">{midiToNoteName(low)}</p>
            <RangeKeyboard lowMidi={low} highMidi={startMidi} />
            <div className="range-actions">
              <button type="button" className="range-btn range-btn--primary" onClick={() => measure('high')}>
                고음 측정 시작
              </button>
              <button type="button" className="range-btn" onClick={() => measure('low')}>
                저음 다시 측정
              </button>
            </div>
          </>
        ))}

      {io && step === 'high' && low !== null && (
        <MeasureStage
          key={run}
          kind="high"
          startMidi={startMidi + 1}
          knownGoodMidi={startMidi}
          measured={{ lowMidi: low, highMidi: null }}
          tone={io.tone}
          source={io.input.source}
          onDone={(limit) => {
            setHigh(limit ?? startMidi)
            setStep('highDone')
          }}
          onCancel={backToGuide}
        />
      )}

      {step === 'highDone' && low !== null && high !== null && (
        <>
          <h2 className="range-label range-found">진성 최고음</h2>
          <p className="range-big">{midiToNoteName(high)}</p>
          <RangeKeyboard lowMidi={low} highMidi={high} />
          <div className="range-actions">
            <button type="button" className="range-btn range-btn--primary" onClick={showResult}>
              결과 보기
            </button>
            <button type="button" className="range-btn" onClick={() => measure('falsetto')}>
              가성 최고음도 측정
            </button>
            <button type="button" className="range-btn" onClick={() => measure('high')}>
              고음 다시 측정
            </button>
          </div>
        </>
      )}

      {io && step === 'falsetto' && low !== null && high !== null && (
        <MeasureStage
          key={run}
          kind="falsetto"
          startMidi={high - FALSETTO_START_BELOW}
          measured={{ lowMidi: low, highMidi: high }}
          tone={io.tone}
          source={io.input.source}
          onDone={(limit) => {
            setFalsetto(limit)
            setStep('falsettoDone')
          }}
          onCancel={() => setStep('highDone')}
        />
      )}

      {step === 'falsettoDone' && low !== null && high !== null && (
        <>
          {falsetto === null ? (
            <div className="range-empty__body">
              <h2 className="range-headline range-headline--warn">가성 음을 듣지 못했어요</h2>
            </div>
          ) : (
            <>
              <h2 className="range-label range-found">가성 최고음</h2>
              <p className="range-big">{midiToNoteName(falsetto)}</p>
              <RangeKeyboard lowMidi={low} highMidi={high} falsettoHighMidi={falsetto} />
            </>
          )}
          <div className="range-actions">
            <button type="button" className="range-btn range-btn--primary" onClick={showResult}>
              결과 보기
            </button>
            <button type="button" className="range-btn" onClick={() => measure('falsetto')}>
              가성 다시 측정
            </button>
          </div>
        </>
      )}

      {step === 'result' && low !== null && high !== null && (
        <RangeResult
          initial={{
            lowMidi: low,
            highMidi: Math.max(high, low + 1),
            // 진성 최고음보다 높을 때만 가성 최고음으로 남긴다.
            ...(falsetto !== null && falsetto > high ? { falsettoHighMidi: falsetto } : {}),
          }}
          fromTest
          onPreview={preview}
          onSave={onSave}
          onRetest={backToGuide}
        />
      )}
    </section>
  )
}

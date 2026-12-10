import { useEffect, useMemo, useRef, useState } from 'react'
import type { PitchSource } from '../../core/contracts'
import { centsOff, midiToNoteName } from '../../core/music'
import { MEASURE_DEFAULTS, measureFrame, measureTick, replayCue, startMeasure, stopMeasure } from './measure'
import type { MeasureConfig, MeasureState } from './measure'
import RangeKeyboard from './RangeKeyboard'
import type { ReferenceTone } from './referenceTone'
import { holdProgress } from './stability'

export type StageKind = 'low' | 'high' | 'falsetto'

const STAGE_TITLE: Record<StageKind, string> = {
  low: '저음 측정',
  high: '고음 측정',
  falsetto: '가성 최고음 측정',
}

/** 이 시간 동안 프레임이 없으면 마이크 입력이 끊긴 것으로 안내한다(ms) */
const NO_INPUT_MS = 2000
const TICK_MS = 100
/** 음정 표시 막대가 보여주는 범위(±cent) */
const METER_RANGE_CENTS = 150

interface Props {
  kind: StageKind
  /** 첫 기준음 */
  startMidi: number
  /** 앞 단계에서 이미 낼 수 있다고 확인된 음 */
  knownGoodMidi?: number
  /** 앞 단계까지 측정된 음역(건반에 미리 칠한다) */
  measured: { lowMidi: number | null; highMidi: number | null }
  tone: ReferenceTone
  source: PitchSource
  /** 측정이 끝났을 때. 한 번도 성공하지 못했으면 null. */
  onDone: (limitMidi: number | null) => void
  onCancel: () => void
}

/** 지금 상태를 한 줄로. 화면에는 띄우지 않고 보조 기술에만 읽어 준다(시안은 설명 문장 없이 막대로만 보여 준다) */
function feedbackText(state: MeasureState, cents: number | null): string {
  if (state.phase === 'listening') return '기준음을 들어 보세요'
  if (cents === null) return '‘아~’ 소리로 따라 불러 주세요'
  if (Math.abs(cents) <= MEASURE_DEFAULTS.hold.toleranceCents) return '좋아요, 그대로 유지하세요'
  if (Math.abs(Math.abs(cents) - 1200) <= 100) {
    return cents > 0 ? '한 옥타브 높게 부르고 있어요' : '한 옥타브 낮게 부르고 있어요'
  }
  return cents > 0 ? '높아요. 조금 낮춰 보세요' : '낮아요. 조금 높여 보세요'
}

/** 한 방향 측정을 진행하는 화면(10차 시안). 프레임은 PitchSource.subscribe로만 받고, 시간은 프레임 도착 시각으로 잰다. */
export default function MeasureStage({ kind, startMidi, knownGoodMidi, measured, tone, source, onDone, onCancel }: Props) {
  const config = useMemo<MeasureConfig>(
    () => ({ ...MEASURE_DEFAULTS, direction: kind === 'low' ? -1 : 1, startMidi, knownGoodMidi }),
    [kind, startMidi, knownGoodMidi],
  )
  const [state, setState] = useState(() => startMeasure(config, performance.now()))
  const [noInput, setNoInput] = useState(false)
  const lastFrameAt = useRef(0)
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onDoneRef.current = onDone
  })

  useEffect(() => {
    lastFrameAt.current = performance.now()
    const unsubscribe = source.subscribe((frame) => {
      const at = performance.now()
      lastFrameAt.current = at
      setState((prev) => measureFrame(prev, config, { at, midi: frame.midi, clarity: frame.clarity, rms: frame.rms }))
    })
    const timer = setInterval(() => {
      const at = performance.now()
      setState((prev) => measureTick(prev, config, at))
      setNoInput(at - lastFrameAt.current > NO_INPUT_MS)
    }, TICK_MS)
    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [source, config])

  // cue가 바뀔 때마다 기준음을 들려준다.
  // targetMidi는 cue와 함께만 바뀌고, 같은 음을 다시 들려줄 때도 cue가 커진다.
  const { cue, targetMidi, limitMidi } = state
  const done = state.phase === 'done'
  const toneMs = config.toneMs
  useEffect(() => {
    if (done) return
    tone.play({ midi: targetMidi, voice: kind === 'falsetto' ? 'falsetto' : 'chest', durationMs: toneMs })
    return () => tone.stop()
  }, [cue, done, targetMidi, kind, tone, toneMs])

  useEffect(() => {
    if (done) onDoneRef.current(limitMidi)
  }, [done, limitMidi])

  const cents = state.phase === 'singing' && state.heardMidi !== null ? centsOff(state.heardMidi, state.targetMidi) : null
  const progress = holdProgress(state.hold, config.hold)
  const meterPosition = cents === null ? null : Math.min(1, Math.max(-1, cents / METER_RANGE_CENTS))

  // 건반에는 지금까지 성공한 범위를 칠한다.
  const success = state.lastSuccessMidi
  const painted =
    kind === 'low'
      ? { lowMidi: success, highMidi: success === null ? null : startMidi }
      : kind === 'high'
        ? { lowMidi: measured.lowMidi, highMidi: success }
        : { lowMidi: measured.lowMidi, highMidi: measured.highMidi, falsettoHighMidi: success }

  return (
    <>
      <h2 className="range-title">{STAGE_TITLE[kind]}</h2>

      {/* 기준음. 기준음을 듣는 동안은 보조 글자색이고, 따라 부를 차례가 되면 글자색이 된다 */}
      <div className="range-measure">
        <p className="range-big" data-phase={state.phase}>
          {midiToNoteName(state.targetMidi)}
        </p>

        <div className="range-feedback">
          <div className="range-meter" aria-hidden="true">
            <i className="range-meter__zone" />
            <i className="range-meter__center" />
            {meterPosition !== null && <i className="range-meter__needle" style={{ left: `${50 + meterPosition * 50}%` }} />}
          </div>
          <p className="range-meter__labels" aria-hidden="true">
            <span>낮음</span>
            <span>{state.heardMidi !== null ? `들리는 음 ${midiToNoteName(state.heardMidi)}` : '소리 없음'}</span>
            <span>높음</span>
          </p>
          <div
            className="range-hold"
            role="progressbar"
            aria-label="유지 시간"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <i style={{ width: `${progress * 100}%` }} />
          </div>
          <p className="range-visually-hidden" aria-live="polite">
            {feedbackText(state, cents)}
          </p>
        </div>
      </div>

      {noInput && (
        <p className="range-warning" role="alert">
          마이크 입력이 들어오지 않아요
        </p>
      )}

      <RangeKeyboard {...painted} targetMidi={state.targetMidi} heardMidi={state.heardMidi} />

      <div className="range-actions">
        <button type="button" className="range-btn range-btn--primary" onClick={() => setState((prev) => stopMeasure(prev))}>
          여기까지가 편해요
        </button>
        <button type="button" className="range-btn" onClick={() => setState((prev) => replayCue(prev, performance.now()))}>
          다시 듣기
        </button>
        <button type="button" className="range-btn range-actions__end" onClick={onCancel}>
          그만두기
        </button>
      </div>
    </>
  )
}

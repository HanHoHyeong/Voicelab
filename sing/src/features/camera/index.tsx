import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import type { PostureStatus } from '../../core/types'
import { clearBaseline, loadBaseline, saveBaseline } from './baselineStore'
import './camera.css'
import { isFailure, type CameraPhase } from './cameraState'
import { ISSUE_LABEL, SIGNAL_LABEL } from './coaching'
import { CALIBRATION, POSTURE_TIMING } from './config'
import {
  buildBaseline,
  DEFAULT_BASELINE,
  type PostureBaseline,
  type PostureFrame,
  type PostureMetrics,
  type PostureSignal,
} from './posture'
import { PostureView, type EngineInfo, type FrameSource } from './PostureView'
import { issueMeters, METER_STATE_LABEL, METER_THRESHOLD, readoutFor, type IssueMeter } from './readout'
import { openRecordingMic, useRecorder, type Recorder, type RecorderOptions } from './recorder'
import { RecordingRow } from './RecordingRow'
import { NEUTRAL_POSE, type SyntheticPoseParams } from './syntheticPose'
import { createFigureSource, createFileSource, type TestSource } from './testSources'

type InputKind = 'camera' | 'simulated' | 'figure' | 'file'

type CalibrationState =
  | { step: 'idle' }
  | { step: 'countdown'; left: number }
  | { step: 'collecting' }
  | { step: 'done' }
  | { step: 'failed' }

const INPUT_LABEL: Record<InputKind, string> = {
  camera: '카메라',
  simulated: '가상 자세',
  figure: '그림 입력',
  file: '파일 입력',
}

const DEBUG_REFRESH_MS = 250

/** 주소의 ?input= 값으로 처음 입력을 고른다(예: #/camera?input=simulated). */
function initialInput(): InputKind {
  const query = window.location.hash.split('?')[1] ?? ''
  return new URLSearchParams(query).get('input') === 'simulated' ? 'simulated' : 'camera'
}

/**
 * 자세 카메라 단독 화면(10차 시안): 거울(미리보기), 지금 고칠 한 문장, 항목별 막대와 자세 점수, 작은 버튼, 녹화 버튼.
 * 설명 문장은 두지 않고, 오류는 경고색 한 줄로만 알린다. 개발용 "테스트 입력과 수치"는 시안에 없지만 맨 아래에 남긴다.
 */
export default function CameraPage() {
  const [enabled, setEnabled] = useState(true)
  const [input, setInput] = useState<InputKind>(initialInput)
  const [testSource, setTestSource] = useState<TestSource | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const [pose, setPose] = useState<SyntheticPoseParams>(NEUTRAL_POSE)
  /** "다시 시도"를 누를 때마다 미리보기를 새로 시작시키는 값 */
  const [attempt, setAttempt] = useState(0)

  const [baseline, setBaseline] = useState<PostureBaseline | null>(() => loadBaseline())
  const [calibration, setCalibration] = useState<CalibrationState>({ step: 'idle' })
  const samplesRef = useRef<PostureMetrics[] | null>(null)

  const [phase, setPhase] = useState<CameraPhase>('starting')
  const [status, setStatus] = useState<PostureStatus | null>(null)
  const [debug, setDebug] = useState<{ frame: PostureFrame; info: EngineInfo } | null>(null)
  const debugAtRef = useRef(0)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const recorder = useRecorder(stream, RECORDER_OPTIONS)

  // 테스트 입력을 바꾸거나 화면을 떠날 때 이전 입력을 멈춘다.
  useEffect(() => () => testSource?.stop(), [testSource])

  const source = useMemo<FrameSource | null>(() => {
    if (input === 'camera') return { kind: 'camera' }
    if (input === 'simulated') return { kind: 'simulated' }
    return testSource ? { kind: 'stream', stream: testSource.stream } : null
  }, [input, testSource])

  const active = enabled && source !== null

  const selectInput = (next: InputKind) => {
    setInputError(null)
    setCalibration({ step: 'idle' })
    setInput(next)
    setTestSource(next === 'figure' ? createFigureSource() : null)
  }

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setInputError(null)
    try {
      setTestSource(await createFileSource(file))
    } catch {
      setTestSource(null)
      setInputError('이 파일은 열 수 없어요. 이미지나 영상 파일을 골라 주세요.')
    }
  }

  const onFrame = useCallback((frame: PostureFrame, info: EngineInfo) => {
    if (samplesRef.current && frame.raw) samplesRef.current.push(frame.raw)
    const now = performance.now()
    if (now - debugAtRef.current >= DEBUG_REFRESH_MS) {
      debugAtRef.current = now
      setDebug({ frame, info })
    }
  }, [])

  // 기준 자세 잡기: 카운트다운 → 수집 → 중앙값 저장
  useEffect(() => {
    if (calibration.step === 'countdown') {
      const left = calibration.left
      const timer = window.setTimeout(() => {
        if (left > 1) {
          setCalibration({ step: 'countdown', left: left - 1 })
        } else {
          samplesRef.current = []
          setCalibration({ step: 'collecting' })
        }
      }, 1000)
      return () => window.clearTimeout(timer)
    }
    if (calibration.step === 'collecting') {
      // 추론이 느린 기기에서도 표본이 모일 때까지 기다리되, 너무 오래 걸리면 그만둔다.
      const startedAt = performance.now()
      const timer = window.setInterval(() => {
        const elapsedSec = (performance.now() - startedAt) / 1000
        const samples = samplesRef.current ?? []
        const usable = samples.filter((sample) => sample.frontal).length
        const enough = elapsedSec >= CALIBRATION.collectSec && usable >= CALIBRATION.minSamples
        if (!enough && elapsedSec < CALIBRATION.timeoutSec) return
        const built = buildBaseline(samples, CALIBRATION.minSamples)
        samplesRef.current = null
        if (built) {
          setBaseline(saveBaseline(built))
          setCalibration({ step: 'done' })
        } else {
          setCalibration({ step: 'failed' })
        }
      }, 100)
      return () => {
        window.clearInterval(timer)
        samplesRef.current = null
      }
    }
  }, [calibration])

  const calibrating = calibration.step === 'countdown' || calibration.step === 'collecting'
  const canCalibrate = active && phase === 'running' && status?.detected === true && !calibrating

  const toggle = () => {
    setEnabled((on) => !on)
    setCalibration({ step: 'idle' })
    setStatus(null)
    setDebug(null)
  }

  const retry = () => {
    setCalibration({ step: 'idle' })
    setStatus(null)
    setDebug(null)
    setAttempt((n) => n + 1)
  }

  const resetBaseline = () => {
    clearBaseline()
    setBaseline(null)
    setCalibration({ step: 'idle' })
  }

  const frame = active ? debug?.frame : undefined
  const live = active && phase === 'running' && status?.detected === true
  const readout = readoutFor({ enabled, hasSource: source !== null, calibrating, phase, status, frame })
  const meters = issueMeters(status, frame, live)
  // 점수는 프레임마다 조금씩 움직이므로 디버그 프레임의 최신 값을 쓴다.
  const score = live ? (frame?.status.detected ? frame.status.score : status.score) : null
  const failed = active && isFailure(phase)

  return (
    <section className="camera-page" aria-labelledby="camera-page-title">
      <h1 id="camera-page-title" className="camera-sr-only">
        자세 카메라
      </h1>

      {/* 거울. 꺼져 있으면 점선 테두리만 남고, 기준 자세를 잡는 동안은 고칠 자세 표시 대신 숫자를 센다 */}
      <div
        className="camera-stage"
        data-off={active ? undefined : ''}
        data-counting={active && calibrating ? '' : undefined}
      >
        {active && (
          <PostureView
            key={attempt}
            source={source}
            baseline={baseline}
            simulatedPose={pose}
            onPosture={setStatus}
            onFrame={onFrame}
            onPhase={setPhase}
            onStream={setStream}
            showNotice={false}
          />
        )}
        {active && calibrating && (
          <div className="camera-count">
            {calibration.step === 'countdown' ? (
              <>
                <b>{calibration.left}</b>
                <span>바른 자세로 정면을 보고 서 주세요</span>
              </>
            ) : (
              <span>그대로 계세요</span>
            )}
          </div>
        )}
      </div>

      <div className="camera-page__side">
        <p className="camera-say" data-tone={readout.tone} role="status">
          {readout.headline}
        </p>
        <Meters meters={meters} />
        <p className="camera-score">
          <span>자세 점수</span>
          <b>{score ?? '–'}</b>
        </p>
      </div>

      <div className="camera-controls">
        <div className="camera-buttons">
          {!enabled ? (
            <button type="button" className="camera-btn" onClick={toggle}>
              카메라 켜기
            </button>
          ) : failed ? (
            <button type="button" className="camera-btn" onClick={retry}>
              다시 시도
            </button>
          ) : (
            <>
              <button type="button" className="camera-btn" onClick={toggle}>
                카메라 끄기
              </button>
              <button
                type="button"
                className="camera-btn"
                disabled={!canCalibrate}
                onClick={() => setCalibration({ step: 'countdown', left: CALIBRATION.countdownSec })}
              >
                {baseline ? '기준 자세 다시 잡기' : '기준 자세 잡기'}
              </button>
              {baseline && (
                <button type="button" className="camera-btn" disabled={calibrating} onClick={resetBaseline}>
                  기준 자세 지우기
                </button>
              )}
            </>
          )}
        </div>
        {calibration.step === 'failed' && (
          <p className="camera-alert" role="alert">
            기준 자세를 잡지 못했어요
          </p>
        )}
      </div>

      <RecorderSection recorder={recorder} hasStream={stream !== null} />

      <details className="camera-debug">
        <summary>테스트 입력과 수치</summary>
        <div className="camera-debug__body">
          <div className="camera-row" role="group" aria-label="입력 선택">
            {(Object.keys(INPUT_LABEL) as InputKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className="camera-btn"
                aria-pressed={input === kind}
                onClick={() => selectInput(kind)}
              >
                {INPUT_LABEL[kind]}
              </button>
            ))}
          </div>
          {input === 'simulated' && <PoseSliders pose={pose} onChange={setPose} />}
          {input === 'figure' && (
            <p className="camera-muted">
              캔버스에 그린 그림을 카메라 대신 넣어요. 실제 사람이 아니어서 감지되지 않을 수 있고, 모델이 로딩되고
              추론이 도는지 확인하는 용도예요.
            </p>
          )}
          {input === 'file' && (
            <label className="camera-file">
              이미지나 영상 파일
              <input type="file" accept="image/*,video/*" onChange={onFile} />
              <span className="camera-muted">파일은 이 기기 안에서만 읽어요.</span>
            </label>
          )}
          {inputError && <p className="camera-alert">{inputError}</p>}

          <DebugTable frame={frame} info={active ? debug?.info : undefined} baseline={baseline} />
        </div>
      </details>
    </section>
  )
}

/** 항목별 막대: 이름 | 막대 | 상태. 세로선이 문제로 올리는 기준이라, 선까지 얼마나 남았는지 보인다. */
function Meters({ meters }: { meters: IssueMeter[] }) {
  return (
    <ul className="camera-meters" aria-label="항목별 자세">
      {meters.map((meter) => (
        <li key={meter.issue} className="camera-meter" data-state={meter.state}>
          <span>{ISSUE_LABEL[meter.issue]}</span>
          <span
            className="camera-meter__track"
            role="meter"
            aria-label={ISSUE_LABEL[meter.issue]}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(meter.fill * 100)}
            aria-valuetext={METER_STATE_LABEL[meter.state]}
          >
            <span className="camera-meter__fill" style={{ width: `${meter.fill * 100}%` }} />
            <span className="camera-meter__tick" style={{ left: `${METER_THRESHOLD * 100}%` }} />
          </span>
          <span className="camera-meter__state" aria-hidden="true">
            {METER_STATE_LABEL[meter.state]}
          </span>
        </li>
      ))}
    </ul>
  )
}

function formatClock(seconds: number): string {
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** 이 화면에는 엔진이 없으므로 녹화할 때만 마이크를 따로 연다 */
const RECORDER_OPTIONS: RecorderOptions = { audio: openRecordingMic }

/**
 * 녹화: 영상이 나올 때만 "녹화 시작", 녹화 중에는 "녹화 끝내기"와 지난 시간, 끝나면 그 자리에 녹화본 한 줄.
 * 녹화할 수 없는 브라우저에서는 아무것도 두지 않는다(노래 화면과 같다).
 */
function RecorderSection({ recorder, hasStream }: { recorder: Recorder; hasStream: boolean }) {
  const { supported, recording, elapsedSec, result, error } = recorder
  if (!supported) return null
  let body: ReactNode = null
  if (recording) {
    body = (
      <button type="button" className="camera-btn camera-btn--rec" data-recording="true" onClick={recorder.stop}>
        <span className="camera-btn__dot" aria-hidden="true" />
        녹화 끝내기 <span className="camera-btn__time">{formatClock(elapsedSec)}</span>
      </button>
    )
  } else if (result) {
    body = <RecordingRow recording={result} onDiscard={recorder.discard} />
  } else if (hasStream) {
    body = (
      <button type="button" className="camera-btn camera-btn--rec" onClick={recorder.start}>
        <span className="camera-btn__dot" aria-hidden="true" />
        녹화 시작
      </button>
    )
  }
  if (!body && !error) return null
  return (
    <div className="camera-rec" role="group" aria-label="녹화">
      {body}
      {error && (
        <p className="camera-alert" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

interface SliderSpec {
  key: Exclude<keyof SyntheticPoseParams, 'hipsVisible'>
  label: string
  min: number
  max: number
  step: number
  /** 표시할 때 곱하는 값과 단위 */
  scale: number
  unit: string
}

const SLIDERS: SliderSpec[] = [
  { key: 'shoulderLift', label: '어깨 들기', min: 0, max: 0.08, step: 0.005, scale: 100, unit: 'cm' },
  { key: 'tiltDeg', label: '어깨 기울이기', min: -12, max: 12, step: 0.5, scale: 1, unit: '°' },
  { key: 'headForward', label: '머리 내밀기', min: 0, max: 0.12, step: 0.005, scale: 100, unit: 'cm' },
  { key: 'headPitchDeg', label: '고개 숙이기', min: 0, max: 35, step: 1, scale: 1, unit: '°' },
  { key: 'leanDeg', label: '상체 구부리기', min: 0, max: 25, step: 1, scale: 1, unit: '°' },
  { key: 'shoulderRound', label: '어깨 말기', min: 0, max: 0.06, step: 0.005, scale: 100, unit: 'cm' },
  { key: 'turnDeg', label: '몸 돌리기', min: -60, max: 60, step: 1, scale: 1, unit: '°' },
  { key: 'distance', label: '카메라 거리', min: 1, max: 3.5, step: 0.1, scale: 1, unit: 'm' },
]

function PoseSliders({ pose, onChange }: { pose: SyntheticPoseParams; onChange: (pose: SyntheticPoseParams) => void }) {
  return (
    <div className="camera-sliders">
      <p className="camera-muted">
        카메라와 모델 없이 합성 랜드마크를 판정해요. 바른 자세에서 기준 자세를 잡은 뒤 값을 움직여 보세요.
      </p>
      {SLIDERS.map((spec) => (
        <label key={spec.key}>
          <span>{spec.label}</span>
          <input
            type="range"
            min={spec.min}
            max={spec.max}
            step={spec.step}
            value={pose[spec.key]}
            onChange={(event) => onChange({ ...pose, [spec.key]: Number(event.target.value) })}
          />
          <output>
            {(pose[spec.key] * spec.scale).toFixed(spec.scale === 100 || spec.step < 1 ? 1 : 0)}
            {spec.unit}
          </output>
        </label>
      ))}
      <div className="camera-row">
        <label className="camera-check">
          <input
            type="checkbox"
            checked={pose.hipsVisible}
            onChange={(event) => onChange({ ...pose, hipsVisible: event.target.checked })}
          />
          엉덩이까지 보임
        </label>
        <button type="button" className="camera-btn" onClick={() => onChange(NEUTRAL_POSE)}>
          바른 자세로
        </button>
      </div>
    </div>
  )
}

interface DebugRow {
  signal: PostureSignal
  current: (m: PostureMetrics) => number | null
  base: (b: PostureBaseline) => number | null
  deviation: (frame: PostureFrame) => number | null | undefined
  /** 차이를 %로 보여 줄지 */
  percent?: boolean
}

const DEBUG_ROWS: DebugRow[] = [
  { signal: 'neckDrop', current: (m) => m.neck, base: (b) => b.neck, deviation: (f) => f.deviations?.neckDrop, percent: true },
  { signal: 'tilt', current: (m) => m.tilt, base: (b) => b.tilt, deviation: (f) => f.deviations?.tiltSigned },
  { signal: 'headDepth', current: (m) => m.headDepth, base: (b) => b.headDepth, deviation: (f) => f.deviations?.headDepth },
  { signal: 'headPitch', current: (m) => m.headPitch, base: (b) => b.headPitch, deviation: (f) => f.deviations?.headPitch },
  { signal: 'torsoLean', current: (m) => m.torsoLean, base: (b) => b.torsoLean, deviation: (f) => f.deviations?.torsoLean },
  {
    signal: 'torsoShrink',
    current: (m) => m.torso,
    base: (b) => b.torso,
    deviation: (f) => f.deviations?.torsoShrink,
    percent: true,
  },
  {
    signal: 'shoulderNarrow',
    current: (m) => m.shoulderOpen,
    base: (b) => b.shoulderOpen,
    deviation: (f) => f.deviations?.shoulderNarrow,
    percent: true,
  },
]

function num(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined ? '–' : value.toFixed(digits)
}

function DebugTable({
  frame,
  info,
  baseline,
}: {
  frame: PostureFrame | undefined
  info: EngineInfo | undefined
  baseline: PostureBaseline | null
}) {
  const metrics = frame?.metrics ?? null
  return (
    <>
      <table className="camera-table">
        <thead>
          <tr>
            <th scope="col">신호</th>
            <th scope="col">현재</th>
            <th scope="col">기준</th>
            <th scope="col">차이</th>
            <th scope="col">수준</th>
          </tr>
        </thead>
        <tbody>
          {DEBUG_ROWS.map((row) => {
            const deviation = frame ? row.deviation(frame) : null
            const level = frame?.levels?.signals[row.signal]
            return (
              <tr key={row.signal} data-over={level !== undefined && level >= 1 ? '' : undefined}>
                <th scope="row">{SIGNAL_LABEL[row.signal]}</th>
                <td>{num(metrics ? row.current(metrics) : null)}</td>
                <td>{num(row.base(baseline ?? DEFAULT_BASELINE))}</td>
                <td>
                  {row.percent
                    ? deviation === null || deviation === undefined
                      ? '–'
                      : `${(deviation * 100).toFixed(1)}%`
                    : num(deviation)}
                </td>
                <td>{num(level)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <dl className="camera-facts">
        <div>
          <dt>수준</dt>
          <dd>1.00 이상이 {POSTURE_TIMING.raiseAfterSec}초 이어지면 고칠 자세로 올려요</dd>
        </div>
        <div>
          <dt>정면 여부</dt>
          <dd>
            {frame ? (frame.frontal ? '정면' : '정면 아님') : '–'} (고개 {num(metrics?.headYaw)}, 몸{' '}
            {num(metrics?.bodyTurn)})
          </dd>
        </div>
        <div>
          <dt>추론</dt>
          <dd>
            {info ? `${info.fps.toFixed(1)}회/초, ${info.inferMs.toFixed(1)}ms` : '–'}
            {info?.model ? `, ${info.model} 모델(${info.delegate})` : ''}
          </dd>
        </div>
        <div>
          <dt>영상 크기</dt>
          <dd>{info ? `${info.width}×${info.height}` : '–'}</dd>
        </div>
      </dl>
    </>
  )
}

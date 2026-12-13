import { useEffect, useMemo, useRef, useState } from 'react'
import type { LoopRange, PitchFrame } from '../core/contracts'
import { createEngine } from '../core/engine'
import { centsOff, centsOffIgnoringOctave, midiToNoteName, noteAt, phraseAt } from '../core/music'
import type { Song } from '../core/types'
import { demoSong } from '../data/demoSong'
import './audioLab.css'
import { measureInputLatency, type CalibrationResult } from './calibration'
import {
  DEFAULT_INPUT_LATENCY_MS,
  MAX_INPUT_LATENCY_MS,
  MIN_INPUT_LATENCY_MS,
  getInputLatencyMs,
  onInputLatencyChange,
  setInputLatencyMs,
} from './latency'
import { MicPitchSource } from './micPitchSource'
import { MAX_RATE, MIN_RATE } from './songTransport'
import { createTestBackingUrl } from './wav'
import { WebAudioTransport } from './webAudioTransport'

/**
 * 오디오 엔진을 손으로 만져 보는 화면. 엔진 계약(Transport, PitchSource)의 모든 조작과
 * 지연 보정을 여기서 확인한다. 주소에 pitch=mock을 붙이면 마이크 없이 가짜 목소리로 볼 수 있다.
 */

const COUNT_IN_CHOICES = [0, 2, 4, 8]
const REPEAT_CHOICES: (number | null)[] = [null, 1, 2, 3, 5]
const MIN_TRANSPOSE = -6
const MAX_TRANSPOSE = 6

/** RMS(0~1)를 미터 길이(0~100%)로. -60dB 이하는 0. */
function meterPercent(rms: number): number {
  if (rms <= 0) return 0
  return Math.max(0, Math.min(100, ((20 * Math.log10(rms) + 60) / 60) * 100))
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function Meter({ value, testId }: { value: number; testId?: string }) {
  return (
    <span className="audio-lab__meter" data-testid={testId} data-value={value.toFixed(4)}>
      <span className="audio-lab__meter-fill" style={{ width: `${meterPercent(value)}%` }} />
    </span>
  )
}

export default function AudioLabPage() {
  // 시험용 WAV는 처음 켤 때 한 번만 만들고, 화면을 떠날 때 놓는다
  const [testBackingUrl, setTestBackingUrl] = useState<string | null>(null)
  const [fileMode, setFileMode] = useState(false)
  const song: Song = useMemo(
    () => (fileMode && testBackingUrl ? { ...demoSong, audio: { backingUrl: testBackingUrl } } : demoSong),
    [fileMode, testBackingUrl],
  )
  const engine = useMemo(() => createEngine(song), [song])
  const { transport, pitch } = engine
  const audio = transport instanceof WebAudioTransport ? transport.audio : null

  // 피치 프레임은 초당 50개씩 오므로 ref에 모아 두고, 화면은 50ms마다 한 번 옮겨 그린다
  const latest = useRef<{ frame: PitchFrame | null; count: number }>({ frame: null, count: 0 })
  const [pitchView, setPitchView] = useState<{ frame: PitchFrame | null; count: number }>({ frame: null, count: 0 })
  const [loopCount, setLoopCount] = useState(0)
  const [loopId, setLoopId] = useState('')
  const [countInBeats, setCountInBeats] = useState(4)
  const [repeat, setRepeat] = useState<number | null>(null)
  const [rate, setRate] = useState(1)
  const [transpose, setTranspose] = useState(0)
  const [backingVolume, setBackingVolume] = useState(0.8)
  const [guideVolume, setGuideVolume] = useState(0.7)
  const [micOn, setMicOn] = useState(false)
  const [micError, setMicError] = useState<string | null>(null)
  const [playError, setPlayError] = useState<string | null>(null)
  const [latencyMs, setLatencyMs] = useState(getInputLatencyMs)
  const [calibrating, setCalibrating] = useState(false)
  const [calibration, setCalibration] = useState<CalibrationResult | null>(null)
  const [calibrationError, setCalibrationError] = useState<string | null>(null)

  const loop: LoopRange | null = useMemo(() => {
    const phrase = demoSong.phrases.find((p) => p.id === loopId)
    return phrase ? { start: phrase.start, end: phrase.end, countInBeats, repeat } : null
  }, [loopId, countInBeats, repeat])

  // 엔진이 바뀌면(파일 반주 전환) 지금 조작 상태를 새 엔진에 다시 건다
  const settings = useRef({ loop, rate, transpose, backingVolume, guideVolume })
  useEffect(() => {
    settings.current = { loop, rate, transpose, backingVolume, guideVolume }
  })
  useEffect(() => {
    const current = settings.current
    transport.setLoop(current.loop)
    transport.setRate(current.rate)
    transport.setTranspose(current.transpose)
    transport.setVolume('backing', current.backingVolume)
    transport.setVolume('guide', current.guideVolume)
    latest.current = { frame: null, count: 0 }
    const offPitch = pitch.subscribe((frame) => {
      latest.current = { frame, count: latest.current.count + 1 }
    })
    const offLoop = transport.on('loop', ({ iteration }) => setLoopCount(iteration))
    // 곡 시간·상태도 이 주기로 다시 그린다
    const timer = setInterval(() => setPitchView({ ...latest.current }), 50)
    return () => {
      offPitch()
      offLoop()
      clearInterval(timer)
      setMicOn(false)
      engine.dispose()
    }
  }, [engine, pitch, transport])

  useEffect(() => onInputLatencyChange(setLatencyMs), [])
  useEffect(() => {
    if (!testBackingUrl) return
    return () => URL.revokeObjectURL(testBackingUrl)
  }, [testBackingUrl])

  const play = () => {
    setPlayError(null)
    if (pitch.kind === 'mock') void pitch.start()
    transport.play().catch((error: unknown) => setPlayError(errorMessage(error)))
  }

  const applyLoop = (next: { id?: string; countIn?: number; repeat?: number | null }) => {
    const id = next.id ?? loopId
    const beats = next.countIn ?? countInBeats
    const times = next.repeat !== undefined ? next.repeat : repeat
    setLoopId(id)
    setCountInBeats(beats)
    setRepeat(times)
    setLoopCount(0)
    const phrase = demoSong.phrases.find((p) => p.id === id)
    transport.setLoop(phrase ? { start: phrase.start, end: phrase.end, countInBeats: beats, repeat: times } : null)
  }

  const changeTranspose = (next: number) => {
    const value = Math.max(MIN_TRANSPOSE, Math.min(next, MAX_TRANSPOSE))
    setTranspose(value)
    transport.setTranspose(value)
  }

  const toggleMic = () => {
    setMicError(null)
    if (micOn) {
      pitch.stop()
      latest.current = { ...latest.current, frame: null }
      setMicOn(false)
      return
    }
    pitch.start().then(
      () => setMicOn(true),
      (error: unknown) => setMicError(errorMessage(error)),
    )
  }

  const calibrate = () => {
    setCalibrating(true)
    setCalibration(null)
    setCalibrationError(null)
    measureInputLatency()
      .then((result) => {
        setCalibration(result)
        setInputLatencyMs(Math.round(result.inputLatencyMs))
      })
      .catch((error: unknown) => setCalibrationError(errorMessage(error)))
      .finally(() => setCalibrating(false))
  }

  const time = transport.now()
  const note = noteAt(demoSong.notes, time)
  const phrase = phraseAt(demoSong.phrases, time)
  const frame = pitchView.frame
  const sung = frame?.midi ?? null
  const frameNote = frame ? noteAt(demoSong.notes, frame.time) : null
  const target = frameNote ? frameNote.midi + transport.transpose : null
  const micInfo = pitch instanceof MicPitchSource ? pitch.info() : null
  const reportedOutputLatency = audio?.reportedOutputLatency() ?? null
  const fileRms = audio?.fileOutputRms() ?? null

  return (
    <section className="audio-lab">
      <header className="audio-lab__header">
        <h1>오디오 실험실</h1>
        <p>
          엔진: <span data-testid="lab-engine">{audio ? `Web Audio(${audio.mode === 'file' ? '파일 반주' : '합성 반주'})` : '목(소리 없음)'}</span>
          {' · '}피치: {pitch.kind === 'mic' ? '마이크' : '가짜 목소리'}
        </p>
      </header>

      <div className="audio-lab__panel">
        <h2>재생</h2>
        <div className="audio-lab__row">
          <button className="audio-lab__button audio-lab__button--primary" onClick={play}>
            재생
          </button>
          <button className="audio-lab__button" onClick={() => transport.pause()}>
            일시정지
          </button>
          <button className="audio-lab__button" onClick={() => transport.stop()}>
            정지
          </button>
          <span className="audio-lab__status">
            상태 <strong data-testid="lab-state">{transport.state}</strong>
            <span className="audio-lab__badge" data-testid="lab-countin" hidden={!transport.isCountIn()}>
              카운트인
            </span>
          </span>
        </div>
        <label className="audio-lab__field audio-lab__field--wide">
          <span>
            곡 시간 <strong data-testid="lab-time">{time.toFixed(2)}</strong> / {demoSong.duration.toFixed(2)}초
          </span>
          <input
            type="range"
            min={0}
            max={demoSong.duration}
            step={0.1}
            value={Math.max(0, time)}
            onChange={(e) => transport.seek(Number(e.target.value))}
          />
        </label>
        <p className="audio-lab__readout">
          소절: {phrase?.text ?? '-'}
          {' · '}기준음:{' '}
          {note ? `${midiToNoteName(note.midi + transport.transpose)} (${note.lyric ?? '~'}, ${note.register})` : '-'}
        </p>
        <div className="audio-lab__row">
          <span>출력 레벨</span>
          <Meter value={audio?.outputLevel() ?? 0} testId="lab-level" />
          {fileRms !== null && <span data-testid="lab-file-rms">파일 재생 RMS {fileRms.toFixed(3)}</span>}
        </div>
        {playError && <p className="audio-lab__error">{playError}</p>}
      </div>

      <div className="audio-lab__panel">
        <h2>구간 반복</h2>
        <div className="audio-lab__row">
          <label className="audio-lab__field">
            <span>소절</span>
            <select value={loopId} onChange={(e) => applyLoop({ id: e.target.value })} data-testid="lab-loop">
              <option value="">없음</option>
              {demoSong.phrases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.text}
                </option>
              ))}
            </select>
          </label>
          <label className="audio-lab__field">
            <span>카운트인</span>
            <select value={countInBeats} onChange={(e) => applyLoop({ countIn: Number(e.target.value) })}>
              {COUNT_IN_CHOICES.map((beats) => (
                <option key={beats} value={beats}>
                  {beats === 0 ? '없음' : `${beats}박`}
                </option>
              ))}
            </select>
          </label>
          <label className="audio-lab__field">
            <span>횟수</span>
            <select
              value={repeat ?? ''}
              onChange={(e) => applyLoop({ repeat: e.target.value === '' ? null : Number(e.target.value) })}
            >
              {REPEAT_CHOICES.map((times) => (
                <option key={times ?? 'infinite'} value={times ?? ''}>
                  {times === null ? '무한' : `${times}회`}
                </option>
              ))}
            </select>
          </label>
          <span className="audio-lab__status">
            끝난 회차 <strong data-testid="lab-loop-count">{loopCount}</strong>
          </span>
        </div>
      </div>

      <div className="audio-lab__panel">
        <h2>속도 · 키 · 음량</h2>
        <div className="audio-lab__row">
          <label className="audio-lab__field audio-lab__field--slider">
            <span>
              속도 <strong data-testid="lab-rate">{transport.rate.toFixed(2)}x</strong>
            </span>
            <input
              type="range"
              min={MIN_RATE}
              max={MAX_RATE}
              step={0.05}
              value={rate}
              onChange={(e) => {
                const value = Number(e.target.value)
                setRate(value)
                transport.setRate(value)
              }}
            />
          </label>
          <div className="audio-lab__field">
            <span>
              키 <strong data-testid="lab-transpose">{transpose > 0 ? `+${transpose}` : transpose}</strong>
            </span>
            <span className="audio-lab__stepper">
              <button className="audio-lab__button" aria-label="키 내리기" onClick={() => changeTranspose(transpose - 1)}>
                −
              </button>
              <button className="audio-lab__button" onClick={() => changeTranspose(0)}>
                원키
              </button>
              <button className="audio-lab__button" aria-label="키 올리기" onClick={() => changeTranspose(transpose + 1)}>
                +
              </button>
            </span>
          </div>
          <label className="audio-lab__field audio-lab__field--slider">
            <span>반주 음량 {Math.round(backingVolume * 100)}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={backingVolume}
              onChange={(e) => {
                const value = Number(e.target.value)
                setBackingVolume(value)
                transport.setVolume('backing', value)
              }}
            />
          </label>
          <label className="audio-lab__field audio-lab__field--slider">
            <span>가이드 음량 {Math.round(guideVolume * 100)}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={guideVolume}
              onChange={(e) => {
                const value = Number(e.target.value)
                setGuideVolume(value)
                transport.setVolume('guide', value)
              }}
            />
          </label>
        </div>
        <label className="audio-lab__check">
          <input
            type="checkbox"
            checked={fileMode}
            disabled={!audio}
            data-testid="lab-file-mode"
            onChange={(e) => {
              if (e.target.checked && !testBackingUrl) setTestBackingUrl(createTestBackingUrl(demoSong))
              setFileMode(e.target.checked)
            }}
          />
          파일 반주 경로 시험: 합성한 WAV를 MR처럼 재생한다(SoundTouch로 속도·키 변경)
        </label>
      </div>

      <div className="audio-lab__panel">
        <h2>실시간 피치</h2>
        <div className="audio-lab__row">
          {pitch.kind === 'mic' ? (
            <button className="audio-lab__button" onClick={toggleMic} data-testid="lab-mic">
              {micOn ? '마이크 끄기' : '마이크 켜기'}
            </button>
          ) : (
            <span>가짜 목소리는 재생 중에만 프레임을 낸다.</span>
          )}
          <span className="audio-lab__pitch">
            <strong data-testid="lab-sung">{sung !== null ? midiToNoteName(sung) : '-'}</strong>
            {sung !== null && (
              <span>
                {' '}
                {Math.round(centsOff(sung, Math.round(sung))) >= 0 ? '+' : ''}
                {Math.round(centsOff(sung, Math.round(sung)))} cent
              </span>
            )}
          </span>
          <span>음량</span>
          <Meter value={frame?.rms ?? 0} />
          <span>선명도 {frame ? frame.clarity.toFixed(2) : '-'}</span>
        </div>
        <p className="audio-lab__readout">
          기준음 대비:{' '}
          {sung !== null && target !== null
            ? `${Math.round(centsOff(sung, target))} cent (옥타브 무시 ${Math.round(centsOffIgnoringOctave(sung, target))} cent)`
            : '-'}
          {' · '}프레임 곡 시간: <span data-testid="lab-frame-time">{frame ? frame.time.toFixed(2) : '-'}</span>
          {' · '}받은 프레임: <span data-testid="lab-frame-count">{pitchView.count}</span>
        </p>
        {micInfo && (
          <p className="audio-lab__readout">
            마이크: {micInfo.label || '(이름 없음)'} · {micInfo.sampleRate}Hz
            {micInfo.reportedLatencyMs !== null && ` · 장치 보고 지연 ${micInfo.reportedLatencyMs.toFixed(0)}ms`}
          </p>
        )}
        {micError && <p className="audio-lab__error">{micError}</p>}
      </div>

      <div className="audio-lab__panel">
        <h2>지연 보정</h2>
        <div className="audio-lab__row">
          <label className="audio-lab__field audio-lab__field--slider">
            <span>
              입력 지연 보정 <strong data-testid="lab-latency">{latencyMs}ms</strong>
            </span>
            <input
              type="range"
              min={MIN_INPUT_LATENCY_MS}
              max={MAX_INPUT_LATENCY_MS}
              step={1}
              value={latencyMs}
              onChange={(e) => setInputLatencyMs(Number(e.target.value))}
            />
          </label>
          <button className="audio-lab__button" onClick={() => setInputLatencyMs(DEFAULT_INPUT_LATENCY_MS)}>
            기본값({DEFAULT_INPUT_LATENCY_MS}ms)
          </button>
          <button className="audio-lab__button" onClick={calibrate} disabled={calibrating}>
            {calibrating ? '측정 중…' : '스피커로 자동 측정'}
          </button>
        </div>
        <p className="audio-lab__readout">
          출력 지연(브라우저 보고):{' '}
          <span data-testid="lab-output-latency">
            {reportedOutputLatency !== null ? `${(reportedOutputLatency * 1000).toFixed(0)}ms` : '재생 전'}
          </span>
          . 부른 음 표시가 기준음보다 늦으면 값을 올리고, 먼저 나오면 내린다.
        </p>
        {calibration && (
          <p className="audio-lab__readout">
            왕복 {calibration.roundTripMs.toFixed(0)}ms − 출력 {calibration.outputLatencyMs.toFixed(0)}ms = 입력{' '}
            {calibration.inputLatencyMs.toFixed(0)}ms (클릭 {calibration.detected}/{calibration.total}개, 흩어짐{' '}
            {calibration.spreadMs.toFixed(1)}ms)
          </p>
        )}
        {calibrationError && <p className="audio-lab__error">{calibrationError}</p>}
      </div>
    </section>
  )
}

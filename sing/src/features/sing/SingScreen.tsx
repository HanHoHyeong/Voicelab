import { useCallback, useEffect, useMemo, useState } from 'react'
import type { PostureStatus } from '../../core/types'
import { PostureCamera } from '../camera/PostureCamera'
import type { Recorder } from '../camera/recorder'
import { Icon } from './Icon'
import { LoopDone, LoopPanel, LoopStatus } from './LoopPanel'
import { LyricsBand } from './LyricsBand'
import { ProgressBar } from './ProgressBar'
import { SettingsSheet } from './SettingsSheet'
import { StageCanvas } from './StageCanvas'
import { useFrame, useHud } from './hooks'
import type { SingSession } from './session'
import { GRADE_LABELS, POSTURE_HINTS, VIEW_MODES, formatTime, type ViewMode } from './viewModes'

const COUNTDOWN_FROM = 3

/** 열려 있는 창 */
type OpenSheet = 'settings' | 'loop' | null

interface SingScreenProps {
  session: SingSession
  /** true면 3, 2, 1을 센 뒤 재생한다. false면 이미 재생 중인 판(구간 연습)에 들어온 것이다. */
  countdown: boolean
  /** 처음부터 구간 반복 창을 열어 둘지 */
  openLoopPanel: boolean
  fullscreen: boolean
  onToggleFullscreen: () => void
  /** 곡이 끝났거나 끝내기(×)를 눌렀을 때 */
  onFinish: () => void
  /** 카메라 영상과 노래 소리를 담는 녹화기. 녹화본은 결과 화면에서 저장한다. */
  recorder: Recorder
  /** 카메라 영상이 나오고 있어 녹화를 시작할 수 있는지 */
  canRecord: boolean
  onCameraStream: (stream: MediaStream | null) => void
}

function postureHint(status: PostureStatus | null): string | null {
  if (!status) return null
  if (!status.detected) return '상체가 보이게 서 주세요'
  return status.issues.length > 0 ? POSTURE_HINTS[status.issues[0]] : null
}

/**
 * 노래 중 화면(10차 시안). 위에서부터 머리(끝내기, 표지, 곡, 판정과 점수), 음정 띠, 가사 세 줄,
 * 진행 선과 조작 줄(구간 반복 · 처음부터 · 재생 · 전체화면 · 설정). 나머지 설정은 설정 창에 있다.
 * 부스(`?booth`)는 조작 줄 없이 네 귀퉁이에 곡·시간·점수를 두고 단축키로 조작한다(sing.css의 부스 묶음).
 */
export function SingScreen({
  session,
  countdown,
  openLoopPanel,
  fullscreen,
  onToggleFullscreen,
  onFinish,
  recorder,
  canRecord,
  onCameraStream,
}: SingScreenProps) {
  const hud = useHud(session)
  const { song } = session
  const [mode, setMode] = useState<ViewMode>('all')
  const [hints, setHints] = useState(true)
  const [syllables, setSyllables] = useState(true)
  const [count, setCount] = useState<number | null>(countdown ? COUNTDOWN_FROM : null)
  const [sheet, setSheet] = useState<OpenSheet>(openLoopPanel ? 'loop' : null)
  const [cameraOn, setCameraOn] = useState(false)
  const [posture, setPosture] = useState<PostureStatus | null>(null)
  const view = useMemo(() => ({ hints, syllables }), [hints, syllables])

  // 끝난 노트의 판정은 화면 주사율에 맞춰 세션이 직접 처리한다
  useFrame(() => {
    session.update()
  })

  // 시작 카운트다운: 3, 2, 1 뒤에 재생
  useEffect(() => {
    if (count === null) return
    const timer = setTimeout(() => {
      if (count > 1) {
        setCount(count - 1)
      } else {
        setCount(null)
        session.play()
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [count, session])

  useEffect(() => {
    if (hud.ended) onFinish()
  }, [hud.ended, onFinish])

  const playing = hud.transportState === 'playing'
  const counting = count !== null

  // 카운트다운 중에 재생을 누르면 세기를 건너뛰고 바로 시작한다
  const togglePlay = useCallback(() => {
    if (count !== null) {
      setCount(null)
      session.play()
      return
    }
    session.togglePlay()
  }, [count, session])

  const restart = useCallback(() => {
    session.restart()
    if (session.getSnapshot().loop) {
      session.play()
    } else {
      setCount(COUNTDOWN_FROM)
    }
  }, [session])

  // 창을 열면 멈춘다. 창이 가사와 음정 띠를 가리는 동안 노트가 지나가 틀린 것으로 판정되지 않게 한다.
  const openSheet = useCallback(
    (next: Exclude<OpenSheet, null>) => {
      session.pause()
      setCount(null)
      setSheet(next)
    },
    [session],
  )
  const openLoop = useCallback(() => openSheet('loop'), [openSheet])
  const closeSheet = useCallback(() => setSheet(null), [])

  const handlePosture = useCallback((status: PostureStatus) => {
    setPosture((previous) =>
      previous && previous.detected === status.detected && previous.issues.join() === status.issues.join()
        ? previous
        : status,
    )
  }, [])

  // 키보드: Space 재생/일시정지, R 처음부터, 1·2 보기, L 구간 반복, C 카메라, F 전체화면, [ ] 키
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || sheet !== null) return
      const onControl =
        event.target instanceof Element && event.target.closest('button, input, select, textarea, a') != null
      if (event.code === 'Space') {
        if (onControl) return
        event.preventDefault()
        togglePlay()
        return
      }
      const key = event.key.toLowerCase()
      const viewIndex = key.length === 1 ? Number(key) - 1 : -1
      if (viewIndex >= 0 && viewIndex < VIEW_MODES.length) setMode(VIEW_MODES[viewIndex].id)
      else if (key === 'r') restart()
      else if (key === 'l') openLoop()
      else if (key === 'c') setCameraOn((on) => !on)
      else if (key === 'f') onToggleFullscreen()
      else if (key === '[') session.setTranspose(session.getSnapshot().transpose - 1)
      else if (key === ']') session.setTranspose(session.getSnapshot().transpose + 1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheet, togglePlay, restart, openLoop, onToggleFullscreen, session])

  const hint = cameraOn ? (recorder.error ?? postureHint(posture)) : null
  const loopDone = hud.loop !== null && hud.loopDone
  const paused = hud.transportState === 'paused' && !counting && sheet === null && !loopDone

  return (
    <div className="sing-screen" data-view={mode} data-camera={cameraOn || undefined} data-loop={hud.loop ? true : undefined}>
      <header className="sing-head">
        <button type="button" className="sing-button sing-button--icon sing-head__close" onClick={onFinish} aria-label="끝내기">
          <Icon name="close" />
        </button>
        {song.coverUrl ? (
          <img className="sing-head__cover" src={song.coverUrl} alt="" />
        ) : (
          <span className="sing-head__cover" aria-hidden="true" />
        )}
        <div className="sing-head__song">
          <h1>{song.title}</h1>
          <p>{song.artist}</p>
        </div>
        <div className="sing-read" aria-label="실시간 점수">
          <p className="sing-read__judge" key={hud.pop?.seq ?? 0} data-grade={hud.pop?.grade}>
            {hud.pop ? GRADE_LABELS[hud.pop.grade] : ' '}
          </p>
          <p className="sing-read__score">
            {hud.score === null ? '–' : Math.round(hud.score)}
            <small>점</small>
          </p>
        </div>
      </header>

      <div className="sing-lane">
        <StageCanvas session={session} view={view} />
        {paused && <p className="sing-paused">일시정지</p>}
      </div>

      <div className="sing-lyrics">
        <LoopStatus hud={hud} onChange={openLoop} onClear={() => session.clearLoop(playing)} />
        <LyricsBand session={session} loop={hud.loop} count={count} />

        <div className="sing-camera" hidden={!cameraOn}>
          <span className="sing-camera__empty">자세 카메라</span>
          <PostureCamera
            enabled={cameraOn}
            onPosture={handlePosture}
            onStream={onCameraStream}
            className="sing-camera__view"
          />
          {/* 카메라 영상이 나올 때만 보인다(권한 안내 같은 다른 표시를 가리지 않게) */}
          {recorder.supported && (canRecord || recorder.recording) && (
            <button
              type="button"
              className="sing-camera__record"
              data-recording={recorder.recording}
              onClick={recorder.recording ? recorder.stop : recorder.start}
              aria-label={recorder.recording ? `녹화 끝내기 ${formatTime(recorder.elapsedSec)}` : undefined}
            >
              <span className="sing-camera__dot" aria-hidden="true" />
              {recorder.recording ? formatTime(recorder.elapsedSec) : '녹화'}
            </button>
          )}
          {recorder.result && !recorder.recording && <span className="sing-camera__saved">녹화본 있음</span>}
          {hint && (
            <p className="sing-camera__hint" role="status" data-error={recorder.error ? true : undefined}>
              {hint}
            </p>
          )}
        </div>
      </div>

      <footer className="sing-foot">
        <ProgressBar session={session} loop={hud.loop} />
        <div className="sing-ctl">
          <button type="button" className="sing-button sing-button--text" onClick={openLoop} title="구간 반복 (L)">
            구간 반복
          </button>
          <div className="sing-ctl__mid">
            <button type="button" className="sing-button sing-button--icon" onClick={restart} aria-label="처음부터" title="처음부터 (R)">
              <Icon name="restart" />
            </button>
            <button
              type="button"
              className="sing-button sing-button--primary sing-button--play"
              onClick={togglePlay}
              title="재생/일시정지 (Space)"
            >
              <Icon name={playing ? 'pause' : 'play'} />
              {playing ? '일시정지' : '재생'}
            </button>
            <button
              type="button"
              className="sing-button sing-button--icon"
              onClick={onToggleFullscreen}
              aria-label={fullscreen ? '전체화면 끄기' : '전체화면'}
              title="전체화면 (F)"
            >
              <Icon name={fullscreen ? 'minimize' : 'maximize'} />
            </button>
          </div>
          <button type="button" className="sing-button sing-button--text" onClick={() => openSheet('settings')}>
            설정
          </button>
        </div>
      </footer>

      {(sheet !== null || loopDone) && <div className="sing-scrim" onClick={sheet !== null ? closeSheet : undefined} />}
      {sheet === 'settings' && (
        <SettingsSheet
          session={session}
          hud={hud}
          mode={mode}
          onMode={setMode}
          hints={hints}
          onHints={setHints}
          syllables={syllables}
          onSyllables={setSyllables}
          cameraOn={cameraOn}
          onCamera={setCameraOn}
          onClose={closeSheet}
        />
      )}
      {sheet === 'loop' && <LoopPanel session={session} hud={hud} onClose={closeSheet} />}
      {loopDone && sheet === null && (
        <LoopDone
          hud={hud}
          onReplay={() => session.replayLoop()}
          onContinue={() => session.clearLoop()}
          onChange={openLoop}
          onResult={onFinish}
        />
      )}
    </div>
  )
}

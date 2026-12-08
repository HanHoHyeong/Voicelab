import { useCallback, useEffect, useRef, useState } from 'react'
import { createEngine } from '../../core/engine'
import { selectedSong } from '../../data/songs'
import { useRecorder } from '../camera/recorder'
import { ResultScreen } from './ResultScreen'
import { SetupScreen, type SingSettings } from './SetupScreen'
import { SingScreen } from './SingScreen'
import { DEFAULT_COUNT_IN, DEFAULT_REPEAT, loopLabel } from './loopUtils'
import { SingSession } from './session'
import './sing.css'

type Phase = 'setup' | 'singing' | 'result'

interface Run {
  /** 판이 바뀔 때마다 올려 노래 화면을 새로 만든다 */
  id: number
  countdown: boolean
  openLoopPanel: boolean
}

/** 개발 중 마이크 실패 화면을 확인하는 주소: #/sing?micfail */
function simulateMicFailure(): boolean {
  return import.meta.env.DEV && window.location.hash.includes('micfail')
}

/** 노래 화면: 시작 → 카운트다운 → 노래 → 결과. 구간 반복은 노래 화면 안에서 한다. */
export default function SingPage() {
  // 곡 선택 화면에서 고른 곡. 이 화면에 머무는 동안은 바뀌지 않는다.
  const [song] = useState(selectedSong)
  const rootRef = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  const [phase, setPhase] = useState<Phase>('setup')
  const [settings, setSettings] = useState<SingSettings>({ transpose: 0, rate: 1, ignoreOctave: false })
  const [session, setSession] = useState<SingSession | null>(null)
  const [run, setRun] = useState<Run>({ id: 0, countdown: true, openLoopPanel: false })
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  // 녹화는 노래 화면에서 시작해 결과 화면에서 저장하므로, 두 화면보다 위에서 들고 있는다
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
  const recorder = useRecorder(cameraStream, {
    label: '노래',
    // 엔진이 섞어 준 반주와 목소리를 영상과 함께 담는다
    audio: () => {
      const stream = session?.engine.recordingAudio() ?? null
      return stream ? { stream } : null
    },
  })

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // 세션이 바뀌거나 화면을 떠나면 엔진을 정리한다
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __singSession?: SingSession | null }).__singSession = session
    return () => session?.dispose()
  }, [session])

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void rootRef.current?.requestFullscreen().catch(() => {})
  }, [])

  const start = async (options: { practice?: boolean; demoVoice?: boolean } = {}) => {
    if (starting) return
    setStarting(true)
    setError(null)
    const engine = createEngine(song, options.demoVoice ? { pitch: 'mock' } : undefined)
    try {
      if (!options.demoVoice && simulateMicFailure()) throw new Error('마이크 권한이 거부되었습니다 (개발용 재현)')
      await engine.pitch.start()
    } catch (cause) {
      engine.dispose()
      if (alive.current) {
        setError(cause instanceof Error ? cause.message : String(cause))
        setStarting(false)
      }
      return
    }
    if (!alive.current) {
      engine.dispose()
      return
    }
    engine.transport.setTranspose(settings.transpose)
    engine.transport.setRate(settings.rate)
    const next = new SingSession(song, engine)
    next.setIgnoreOctave(settings.ignoreOctave)
    setSession(next)
    setRun((previous) => ({ id: previous.id + 1, countdown: !options.practice, openLoopPanel: Boolean(options.practice) }))
    setPhase('singing')
    setStarting(false)
  }

  const finish = useCallback(() => {
    session?.pause()
    setPhase('result')
  }, [session])

  const retry = () => {
    if (!session) return
    session.clearLoop(false)
    session.restart()
    setRun((previous) => ({ id: previous.id + 1, countdown: true, openLoopPanel: false }))
    setPhase('singing')
  }

  const practice = (phraseIndex: number) => {
    if (!session) return
    const phrase = song.phrases[phraseIndex]
    session.startLoop({
      start: phrase.start,
      end: phrase.end,
      label: loopLabel(song, phraseIndex, phraseIndex),
      countInBeats: DEFAULT_COUNT_IN,
      repeat: DEFAULT_REPEAT,
    })
    setRun((previous) => ({ id: previous.id + 1, countdown: false, openLoopPanel: false }))
    setPhase('singing')
  }

  const exit = () => {
    if (session) {
      const hud = session.getSnapshot()
      setSettings({ transpose: hud.transpose, rate: hud.rate, ignoreOctave: hud.ignoreOctave })
    }
    recorder.discard()
    setSession(null)
    setPhase('setup')
  }

  return (
    <div className="sing" ref={rootRef}>
      {phase === 'setup' && (
        <SetupScreen song={song} settings={settings} onChange={setSettings} onStart={start} starting={starting} error={error} />
      )}
      {phase === 'singing' && session && (
        <SingScreen
          key={run.id}
          session={session}
          countdown={run.countdown}
          openLoopPanel={run.openLoopPanel}
          fullscreen={fullscreen}
          onToggleFullscreen={toggleFullscreen}
          onFinish={finish}
          recorder={recorder}
          canRecord={cameraStream !== null}
          onCameraStream={setCameraStream}
        />
      )}
      {phase === 'result' && session && (
        <ResultScreen
          session={session}
          onRetry={retry}
          onPractice={practice}
          onExit={exit}
          recording={recorder.result}
          onDiscardRecording={recorder.discard}
        />
      )}
    </div>
  )
}

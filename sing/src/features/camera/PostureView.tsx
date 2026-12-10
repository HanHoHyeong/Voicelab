import { useCallback, useEffect, useRef, useState } from 'react'
import type { PostureStatus } from '../../core/types'
import './camera.css'
import { cameraFailureOf, isFailure, PHASE_MESSAGE, type CameraFailure, type CameraPhase } from './cameraState'
import { ISSUE_LABEL } from './coaching'
import { CAMERA_CONSTRAINTS, INFERENCE_FPS, type PoseModelVariant } from './config'
import type { PoseInput } from './landmarks'
import { drawOverlay, readOverlayColors } from './overlay'
import { detectPose, loadPoseModel, type LoadedPoseModel, type PoseDelegate } from './poseModel'
import { createPostureTracker, statusChanged, type PostureBaseline, type PostureFrame } from './posture'
import { NEUTRAL_POSE, synthesizePose, type SyntheticPoseParams } from './syntheticPose'

/**
 * 영상이 어디서 오는지.
 * - camera: 기기 카메라
 * - stream: 밖에서 만든 스트림(캔버스 합성 입력, 영상 파일 등 테스트용)
 * - simulated: 카메라·모델 없이 합성 랜드마크를 바로 판정한다(판정과 화면 확인용)
 */
export type FrameSource = { kind: 'camera' } | { kind: 'stream'; stream: MediaStream } | { kind: 'simulated' }

/** 디버그용 실행 정보 */
export interface EngineInfo {
  delegate: PoseDelegate | null
  model: PoseModelVariant | null
  width: number
  height: number
  /** 추론 한 번에 걸린 시간(ms) */
  inferMs: number
  /** 실제 초당 추론 횟수 */
  fps: number
}

export interface PostureViewProps {
  source?: FrameSource
  /** 기준 자세. null이면 평균 체형 기본값과 비교한다. */
  baseline: PostureBaseline | null
  /** source가 simulated일 때 판정할 자세 */
  simulatedPose?: SyntheticPoseParams
  className?: string
  /** 판정이 바뀔 때 호출된다 */
  onPosture?: (status: PostureStatus) => void
  /** 추론할 때마다 호출된다(디버그, 기준 자세 수집용) */
  onFrame?: (frame: PostureFrame, info: EngineInfo) => void
  onPhase?: (phase: CameraPhase) => void
  /** 영상 스트림이 준비되거나 꺼질 때 호출된다(녹화용). 가상 자세는 판정 그림을 그리는 캔버스의 스트림을 넘긴다. */
  onStream?: (stream: MediaStream | null) => void
  /** 준비 중·오류 안내를 미리보기 안에 띄울지. 단독 화면은 큰 문장과 버튼으로 따로 알리므로 끈다. 기본값 true. */
  showNotice?: boolean
}

const CAMERA_SOURCE: FrameSource = { kind: 'camera' }
const SIMULATED_SIZE = { width: 640, height: 480 }
const NOT_DETECTED: PostureStatus = { detected: false, issues: [], score: 0 }

type VideoState = 'starting' | 'ready' | CameraFailure
type ModelState = 'loading' | 'ready' | 'error'

/** 최신 값을 담는 ref. 값이 바뀌어도 추론 루프를 다시 시작하지 않게 한다. */
function useLatest<T>(value: T) {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}

/** 항상 최신 콜백을 부르는 고정된 함수. 콜백이 바뀌어도 카메라나 추론 루프를 다시 시작하지 않게 한다. */
function useStableCallback<A extends unknown[]>(callback: ((...args: A) => void) | undefined) {
  const ref = useLatest(callback)
  return useCallback((...args: A) => ref.current?.(...args), [ref])
}

/**
 * 카메라 미리보기 + 자세 판정. 마운트돼 있는 동안만 카메라를 쓰고, 언마운트되면 스트림을 끈다.
 * 부모 크기에 맞춰 채운다.
 */
export function PostureView({
  source = CAMERA_SOURCE,
  baseline,
  simulatedPose = NEUTRAL_POSE,
  className,
  onPosture,
  onFrame,
  onPhase,
  onStream,
  showNotice = true,
}: PostureViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const modelRef = useRef<LoadedPoseModel | null>(null)
  const [tracker] = useState(() => createPostureTracker(baseline))

  const [videoState, setVideoState] = useState<VideoState>('starting')
  const [modelState, setModelState] = useState<ModelState>('loading')
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<PostureStatus | null>(null)

  const emitPosture = useStableCallback(onPosture)
  const emitFrame = useStableCallback(onFrame)
  const emitPhase = useStableCallback(onPhase)
  const emitStream = useStableCallback(onStream)
  const simulatedPoseRef = useLatest(simulatedPose)

  const simulated = source.kind === 'simulated'

  let phase: CameraPhase
  if (simulated) phase = 'running'
  else if (videoState !== 'starting' && videoState !== 'ready') phase = videoState
  else if (modelState === 'error') phase = 'modelError'
  else if (videoState === 'starting') phase = 'starting'
  else if (modelState === 'loading') phase = 'loadingModel'
  else phase = 'running'

  useEffect(() => {
    emitPhase(phase)
  }, [phase, emitPhase])

  useEffect(() => {
    tracker.setBaseline(baseline)
  }, [tracker, baseline])

  // 영상 스트림: 켜고, 정리할 때 반드시 트랙을 멈춘다.
  useEffect(() => {
    if (source.kind === 'simulated') return
    const video = videoRef.current
    if (!video) return
    let cancelled = false
    let stream: MediaStream | null = null
    const ownsStream = source.kind === 'camera'
    const stopOwned = () => {
      if (ownsStream) stream?.getTracks().forEach((track) => track.stop())
    }
    const onEnded = () => {
      if (!cancelled) setVideoState('ended')
    }

    setVideoState('starting')
    const start = async () => {
      try {
        if (source.kind === 'camera') {
          if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('getUserMedia 없음', 'NotSupportedError')
          // 영상만 받는다. 소리는 오디오 엔진이 따로 다룬다.
          stream = await navigator.mediaDevices.getUserMedia({ video: CAMERA_CONSTRAINTS, audio: false })
        } else {
          stream = source.stream
        }
        if (cancelled) {
          stopOwned()
          return
        }
        stream.getVideoTracks()[0]?.addEventListener('ended', onEnded)
        video.srcObject = stream
        await video.play()
        if (cancelled) return
        setVideoState('ready')
        emitStream(stream)
      } catch (error) {
        if (cancelled) return
        stopOwned()
        setVideoState(cameraFailureOf(error))
      }
    }
    void start()

    return () => {
      cancelled = true
      stream?.getVideoTracks()[0]?.removeEventListener('ended', onEnded)
      stopOwned()
      video.srcObject = null
      emitStream(null)
    }
  }, [source, attempt, emitStream])

  // 자세 모델: 한 번 받아 두면 다시 받지 않는다.
  useEffect(() => {
    if (simulated) return
    let cancelled = false
    setModelState(modelRef.current ? 'ready' : 'loading')
    loadPoseModel()
      .then((model) => {
        if (cancelled) return
        modelRef.current = model
        setModelState('ready')
      })
      .catch(() => {
        if (!cancelled) setModelState('error')
      })
    return () => {
      cancelled = true
    }
  }, [simulated, attempt])

  // 추론 루프: 초당 INFERENCE_FPS회로 제한하고 탭이 가려지면 쉰다.
  const running = simulated || (videoState === 'ready' && modelState === 'ready')
  useEffect(() => {
    if (!running) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const colors = readOverlayColors(canvas)
    const interval = 1000 / INFERENCE_FPS
    let raf = 0
    let lastInfer = -Infinity
    let fps = 0
    let emitted: PostureStatus | null = null

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      // requestAnimationFrame은 가려진 탭에서 멈추지만, 창만 가려진 경우까지 확실히 쉰다.
      if (document.hidden) return
      // 화면 주사율(60Hz)의 배수로 떨어지게 약간의 여유를 둔다.
      if (now - lastInfer < interval - 4) return

      let input: PoseInput | null
      let width = SIMULATED_SIZE.width
      let height = SIMULATED_SIZE.height
      const startedAt = performance.now()
      if (simulated) {
        input = synthesizePose(simulatedPoseRef.current, width / height)
      } else {
        const video = videoRef.current
        const model = modelRef.current
        if (!video || !model || video.readyState < 2 || video.videoWidth === 0) return
        width = video.videoWidth
        height = video.videoHeight
        try {
          input = detectPose(model, video, now)
        } catch {
          cancelAnimationFrame(raf)
          setModelState('error')
          return
        }
      }
      const inferMs = performance.now() - startedAt
      if (Number.isFinite(lastInfer)) {
        const instant = 1000 / (now - lastInfer)
        fps = fps === 0 ? instant : fps + (instant - fps) * 0.2
      }
      lastInfer = now

      const frame = tracker.update(input, now / 1000)

      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      drawOverlay(ctx, input, { issues: frame.status.issues, colors, standalone: simulated })

      if (statusChanged(emitted, frame.status)) {
        emitted = frame.status
        setStatus(frame.status)
        emitPosture(frame.status)
      }
      emitFrame(frame, {
        delegate: simulated ? null : (modelRef.current?.delegate ?? null),
        model: simulated ? null : (modelRef.current?.variant ?? null),
        width,
        height,
        inferMs,
        fps,
      })
    }
    raf = requestAnimationFrame(tick)

    // 가상 자세에는 카메라 영상이 없어서, 녹화를 시험할 수 있게 판정 그림을 그리는 캔버스를 영상으로 넘긴다(개발용).
    const canvasStream = simulated && typeof canvas.captureStream === 'function' ? canvas.captureStream(INFERENCE_FPS) : null
    if (canvasStream) emitStream(canvasStream)

    return () => {
      cancelAnimationFrame(raf)
      if (canvasStream) {
        canvasStream.getTracks().forEach((track) => track.stop())
        emitStream(null)
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      tracker.reset()
      setStatus(null)
      // 꺼질 때 마지막 판정이 남아 있지 않게 알린다.
      if (emitted?.detected) emitPosture(NOT_DETECTED)
    }
  }, [running, simulated, tracker, simulatedPoseRef, emitPosture, emitFrame, emitStream])

  const classes = className ? `posture-cam ${className}` : 'posture-cam'

  return (
    <div className={classes} data-phase={phase}>
      <video ref={videoRef} className="posture-cam__video" playsInline muted hidden={simulated} />
      <canvas ref={canvasRef} className="posture-cam__overlay" />
      {phase === 'running' && <StatusBadges status={status} />}
      {phase !== 'running' && showNotice && (
        <div className="posture-cam__notice" role="status">
          <p>{PHASE_MESSAGE[phase]}</p>
          {isFailure(phase) && (
            <button type="button" className="camera-btn" onClick={() => setAttempt((n) => n + 1)}>
              다시 시도
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function StatusBadges({ status }: { status: PostureStatus | null }) {
  if (!status) return null
  return (
    <ul className="posture-cam__badges" role="status" aria-label="자세 판정">
      {!status.detected ? (
        <li className="posture-cam__badge">사람이 보이지 않아요</li>
      ) : status.issues.length === 0 ? (
        <li className="posture-cam__badge" data-tone="good">
          바른 자세
        </li>
      ) : (
        status.issues.map((issue) => (
          <li key={issue} className="posture-cam__badge" data-tone="bad">
            {ISSUE_LABEL[issue]}
          </li>
        ))
      )}
    </ul>
  )
}

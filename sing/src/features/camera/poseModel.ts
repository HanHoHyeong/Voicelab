/**
 * MediaPipe Pose Landmarker(사전학습 모델) 로딩.
 * wasm과 모델은 config.ts의 주소에서 런타임에 받고, 추론은 전부 브라우저 안에서 돈다(영상은 기기 밖으로 나가지 않는다).
 */
import type { PoseLandmarker } from '@mediapipe/tasks-vision'
import { POSE_ASSETS, POSE_MODEL, type PoseModelVariant } from './config'
import type { PoseInput } from './landmarks'

export type PoseDelegate = 'GPU' | 'CPU'

export interface LoadedPoseModel {
  landmarker: PoseLandmarker
  delegate: PoseDelegate
  variant: PoseModelVariant
}

let cached: Promise<LoadedPoseModel> | null = null

async function create(variant: PoseModelVariant): Promise<LoadedPoseModel> {
  // 카메라를 켤 때만 라이브러리를 받도록 동적으로 가져온다(첫 화면 번들에서 빠진다).
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const fileset = await FilesetResolver.forVisionTasks(POSE_ASSETS.wasmBaseUrl)
  const options = (delegate: PoseDelegate) => ({
    baseOptions: { modelAssetPath: POSE_ASSETS.models[variant], delegate },
    runningMode: 'VIDEO' as const,
    numPoses: 1,
  })
  try {
    return { landmarker: await PoseLandmarker.createFromOptions(fileset, options('GPU')), delegate: 'GPU', variant }
  } catch {
    // WebGL을 못 쓰는 환경이면 CPU로 다시 시도한다.
    return { landmarker: await PoseLandmarker.createFromOptions(fileset, options('CPU')), delegate: 'CPU', variant }
  }
}

/**
 * 모델을 한 번만 받아 앱 전체에서 같이 쓴다.
 * 실패하면 캐시를 비워 다음 호출에서 다시 시도한다.
 */
export function loadPoseModel(): Promise<LoadedPoseModel> {
  cached ??= create(POSE_MODEL).catch((error: unknown) => {
    cached = null
    throw error
  })
  return cached
}

let lastTimestamp = 0

/**
 * 영상의 현재 프레임에서 한 사람의 자세를 추정한다. 사람이 없으면 null.
 * VIDEO 모드는 타임스탬프가 반드시 증가해야 해서 여기서 보정한다.
 */
export function detectPose(model: LoadedPoseModel, video: HTMLVideoElement, nowMs: number): PoseInput | null {
  lastTimestamp = Math.max(nowMs, lastTimestamp + 1)
  const result = model.landmarker.detectForVideo(video, lastTimestamp)
  const image = result.landmarks[0]
  if (!image) return null
  return { image, world: result.worldLandmarks[0], aspect: video.videoWidth / video.videoHeight }
}

/**
 * 카메라 자세 체크 설정.
 * 외부에서 받는 파일의 주소와 판정 기준값을 이 파일 한 곳에 모은다.
 */

/** 설치된 @mediapipe/tasks-vision 버전과 맞춘다(wasm과 JS 버전이 다르면 로딩에 실패한다). */
const TASKS_VISION_VERSION = '1.2.3'

/**
 * 런타임에 받는 MediaPipe 파일 주소. 저장소에는 바이너리를 넣지 않는다.
 * 자체 호스팅으로 바꿀 때는 이 객체만 고친다
 * (예: wasmBaseUrl을 '/mediapipe/wasm', 모델을 '/mediapipe/pose_landmarker_lite.task').
 */
export const POSE_ASSETS = {
  /** vision_wasm_internal.{js,wasm}이 들어 있는 폴더 */
  wasmBaseUrl: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`,
  /** 사전학습 Pose Landmarker 모델(float16). lite ≈ 5.8MB */
  models: {
    lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    heavy:
      'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task',
  },
} as const

export type PoseModelVariant = keyof typeof POSE_ASSETS.models

/** 기본 모델. 오디오 분석과 같이 돌아가므로 가장 가벼운 것부터 쓴다. */
export const POSE_MODEL: PoseModelVariant = 'lite'

/** 초당 추론 횟수 상한 */
export const INFERENCE_FPS = 12

/** 카메라에 요청하는 해상도. 모델 입력이 256px이라 크게 받을 필요가 없다. */
export const CAMERA_CONSTRAINTS: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 30 },
}

/** 저장한 기준 자세를 이 시간(ms)까지만 쓴다. 부스는 사용자가 바뀌므로 오래된 기준은 버린다. */
export const BASELINE_MAX_AGE_MS = 6 * 60 * 60 * 1000

/**
 * 판정 기준값. 실제 카메라로 조정할 값이라 한곳에 모았다.
 * on: 이 값을 넘으면 문제 후보, off: 이 값 아래로 내려와야 해제 후보(히스테리시스).
 */
export const POSTURE_THRESHOLDS = {
  /** 랜드마크를 믿는 최소 visibility */
  minVisibility: 0.5,
  /** 정면으로 보는 한계: 코가 두 귀 중앙에서 벗어난 정도(귀 간격 대비) */
  maxHeadYaw: 0.3,
  /** 정면으로 보는 한계: 두 어깨의 깊이 차(어깨 너비 대비) */
  maxBodyTurn: 0.45,

  /** 어깨 들림: 귀–어깨 세로 거리가 기준보다 줄어든 비율 */
  shoulderRaised: { on: 0.12, off: 0.08 },
  /** 어깨 기울어짐: 어깨선 각도가 기준에서 벗어난 정도(도) */
  shoulderTilt: { on: 4, off: 2.5 },
  /** 거북목(깊이): 머리가 어깨보다 앞으로 나온 정도의 증가량(어깨 너비 대비) */
  headForwardDepth: { on: 0.18, off: 0.12 },
  /** 고개 숙임: 코가 귀보다 내려간 정도의 증가량(귀 간격 대비) */
  headPitch: { on: 0.22, off: 0.15 },
  /** 구부정(상체 기울기): 엉덩이→어깨 선이 카메라 쪽으로 기운 각도의 증가량(도) */
  torsoLean: { on: 9, off: 6 },
  /** 구부정(상체 길이): 어깨–엉덩이 세로 길이가 기준보다 줄어든 비율 */
  torsoShrink: { on: 0.07, off: 0.045 },
  /** 어깨 말림(어깨·가슴이 펴지지 않음): 머리 너비 대비 어깨 너비가 기준보다 줄어든 비율 */
  shoulderNarrow: { on: 0.08, off: 0.05 },

  /** 기준 자세가 없을 때(기본값과 비교) 기준값에 곱하는 여유 */
  uncalibratedSlack: 1.6,
} as const

/** 시간 평활과 깜빡임 방지 */
export const POSTURE_TIMING = {
  /** 지표 지수평활 시정수(초) */
  smoothingSec: 0.4,
  /** 문제로 올리기까지 기준을 넘은 채 유지돼야 하는 시간(초) */
  raiseAfterSec: 1.0,
  /** 문제를 내리기까지 해제 기준 아래로 유지돼야 하는 시간(초) */
  clearAfterSec: 0.8,
  /** 사람이 안 보인 지 이 시간이 지나면 미감지로 바꾼다(초) */
  lostAfterSec: 0.6,
  /** 미감지가 이 시간 이상 이어지면 평활 상태를 버린다(초) */
  resetAfterSec: 2.0,
  /** 정면이 아닌 프레임이 이 시간 이상 이어지면 문제 표시를 내린다(초) */
  notFrontalClearSec: 3.0,
} as const

/** 기준 자세 잡기 */
export const CALIBRATION = {
  /** 시작 전 카운트다운(초) */
  countdownSec: 3,
  /** 최소 수집 시간(초) */
  collectSec: 2,
  /** 표본이 모자라도 이 시간(초)이 지나면 수집을 끝낸다 */
  timeoutSec: 8,
  /** 필요한 최소 유효 프레임 수 */
  minSamples: 10,
} as const

/** 점수에서 문제별로 깎는 최대 점수(합 100) */
export const SCORE_WEIGHTS = {
  shoulderRaised: 25,
  shoulderRounded: 20,
  slouch: 20,
  headForward: 20,
  shoulderTilt: 15,
} as const

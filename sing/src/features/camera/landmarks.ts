/**
 * MediaPipe Pose Landmarker가 내는 랜드마크 33개의 인덱스와 좌표 타입.
 * "left/right"는 사람 기준이다(정면 카메라의 원본 영상에서는 왼쪽 어깨가 화면 오른쪽에 보인다).
 */

export interface Point3 {
  x: number
  y: number
  z: number
  /** 화면에 보일 가능성 0~1. 없으면 보이는 것으로 본다. */
  visibility?: number
}

export const LM = {
  nose: 0,
  leftEye: 2,
  rightEye: 5,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
} as const

export const LANDMARK_COUNT = 33

/** 추론 한 번의 결과에서 판정에 쓰는 부분 */
export interface PoseInput {
  /** 정규화 이미지 좌표(x, y는 0~1, 원점은 왼쪽 위) 랜드마크 33개 */
  image: Point3[]
  /** 미터 단위 world 랜드마크 33개(원점은 엉덩이 중앙). 없으면 이미지 z로 대신한다. */
  world?: Point3[]
  /** 영상의 가로/세로 비. x, y를 같은 단위로 맞추는 데 쓴다. */
  aspect: number
}

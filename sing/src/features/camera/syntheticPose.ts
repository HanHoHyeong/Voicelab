/**
 * 합성 자세: 간단한 인체 모형에서 MediaPipe와 같은 형식의 랜드마크 33개를 만든다.
 * 단위 테스트와, 카메라 없이 판정·화면을 확인하는 "가상 자세" 입력에 쓴다.
 */
import { LANDMARK_COUNT, LM, type Point3, type PoseInput } from './landmarks'

export interface SyntheticPoseParams {
  /** 양쪽 어깨를 들어 올린 높이(m) */
  shoulderLift: number
  /** 어깨선 기울기(도). +면 사람 기준 왼쪽 어깨가 내려간다. */
  tiltDeg: number
  /** 머리를 앞으로 내민 거리(m) */
  headForward: number
  /** 고개를 숙인 각도(도) */
  headPitchDeg: number
  /** 상체를 앞으로 구부린 각도(도) */
  leanDeg: number
  /** 어깨를 앞으로 만 거리(m) */
  shoulderRound: number
  /** 몸을 옆으로 돌린 각도(도) */
  turnDeg: number
  /** 카메라와의 거리(m) */
  distance: number
  /** 엉덩이가 화면에 보이는지 */
  hipsVisible: boolean
}

export const NEUTRAL_POSE: SyntheticPoseParams = {
  shoulderLift: 0,
  tiltDeg: 0,
  headForward: 0,
  headPitchDeg: 0,
  leanDeg: 0,
  shoulderRound: 0,
  turnDeg: 0,
  distance: 1.8,
  hipsVisible: true,
}

type Vec = [x: number, y: number, z: number]

const RAD = Math.PI / 180

/**
 * 바르게 선 자세의 관절 위치(m). 원점은 엉덩이 중앙, x는 화면 오른쪽, y는 아래, z는 카메라에서 멀어지는 방향.
 * 사람 기준 왼쪽이 화면 오른쪽(+x)이다.
 */
const BODY: Record<number, Vec> = {
  [LM.nose]: [0, -0.675, -0.1],
  1: [0.02, -0.71, -0.085],
  [LM.leftEye]: [0.032, -0.71, -0.08],
  3: [0.045, -0.71, -0.07],
  4: [-0.02, -0.71, -0.085],
  [LM.rightEye]: [-0.032, -0.71, -0.08],
  6: [-0.045, -0.71, -0.07],
  [LM.leftEar]: [0.075, -0.69, 0],
  [LM.rightEar]: [-0.075, -0.69, 0],
  [LM.mouthLeft]: [0.025, -0.63, -0.085],
  [LM.mouthRight]: [-0.025, -0.63, -0.085],
  [LM.leftShoulder]: [0.18, -0.5, 0],
  [LM.rightShoulder]: [-0.18, -0.5, 0],
  [LM.leftElbow]: [0.21, -0.22, 0],
  [LM.rightElbow]: [-0.21, -0.22, 0],
  [LM.leftWrist]: [0.21, 0.03, -0.03],
  [LM.rightWrist]: [-0.21, 0.03, -0.03],
  17: [0.21, 0.1, -0.03],
  18: [-0.21, 0.1, -0.03],
  19: [0.2, 0.11, -0.04],
  20: [-0.2, 0.11, -0.04],
  21: [0.19, 0.06, -0.04],
  22: [-0.19, 0.06, -0.04],
  [LM.leftHip]: [0.09, 0, 0],
  [LM.rightHip]: [-0.09, 0, 0],
  25: [0.1, 0.45, 0],
  26: [-0.1, 0.45, 0],
  27: [0.1, 0.87, 0.02],
  28: [-0.1, 0.87, 0.02],
  29: [0.1, 0.9, 0.05],
  30: [-0.1, 0.9, 0.05],
  31: [0.11, 0.92, -0.1],
  32: [-0.11, 0.92, -0.1],
}

const HEAD = new Set<number>([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
const FACE = new Set<number>([0, 1, 2, 3, 4, 5, 6, 9, 10])
const ARMS = new Set<number>([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22])

/** 카메라 세로 화각의 절반(도)과 카메라가 보는 높이(m, 엉덩이 기준) */
const HALF_FOV_DEG = 25
const CAMERA_AIM_Y = -0.45

/** 자세 매개변수에서 랜드마크를 만든다. aspect는 영상의 가로/세로 비. */
export function synthesizePose(params: Partial<SyntheticPoseParams> = {}, aspect = 4 / 3): PoseInput {
  const p = { ...NEUTRAL_POSE, ...params }
  const world: Point3[] = []

  for (let i = 0; i < LANDMARK_COUNT; i++) {
    let [x, y, z] = BODY[i]
    const side = Math.sign(BODY[i][0])

    if (ARMS.has(i)) y -= p.shoulderLift
    if (i === LM.leftShoulder || i === LM.rightShoulder) {
      // 어깨선을 가운데를 축으로 기울인다.
      y += side * Math.abs(x) * Math.tan(p.tiltDeg * RAD)
      // 어깨를 앞으로 말면 안쪽·앞쪽으로 움직인다.
      x -= side * p.shoulderRound
      z -= p.shoulderRound
    }
    if (HEAD.has(i)) {
      if (FACE.has(i)) {
        // 귀를 축으로 고개를 숙인다.
        const ear = BODY[LM.leftEar]
        const dy = y - ear[1]
        const dz = z - ear[2]
        const a = p.headPitchDeg * RAD
        y = ear[1] + dy * Math.cos(a) - dz * Math.sin(a)
        z = ear[2] + dz * Math.cos(a) + dy * Math.sin(a)
      }
      // 머리를 내밀면 앞으로 가면서 조금 내려온다.
      z -= p.headForward
      y += p.headForward * 0.3
    }
    if (y < 0) {
      // 엉덩이 위쪽을 엉덩이를 축으로 앞으로 구부린다.
      const a = p.leanDeg * RAD
      const up = -y
      const forward = -z
      y = -(up * Math.cos(a) - forward * Math.sin(a))
      z = -(up * Math.sin(a) + forward * Math.cos(a))
    }
    {
      // 몸 전체를 세로축으로 돌린다.
      const a = p.turnDeg * RAD
      const nx = x * Math.cos(a) + z * Math.sin(a)
      const nz = -x * Math.sin(a) + z * Math.cos(a)
      x = nx
      z = nz
    }

    const isHip = i >= LM.leftHip
    world.push({ x, y, z, visibility: isHip && !p.hipsVisible ? 0.1 : 0.99 })
  }

  // 원근 투영. 초점거리는 영상 높이를 1로 둔 값이다.
  const focal = 1 / (2 * Math.tan(HALF_FOV_DEG * RAD))
  const image = world.map((w) => {
    const depth = p.distance + w.z
    return {
      x: 0.5 + ((w.x / depth) * focal) / aspect,
      y: 0.5 + ((w.y - CAMERA_AIM_Y) / depth) * focal,
      // MediaPipe의 이미지 z는 가로 폭과 같은 단위다.
      z: ((w.z / p.distance) * focal) / aspect,
      visibility: w.visibility,
    }
  })

  return { image, world, aspect }
}

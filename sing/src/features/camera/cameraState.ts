/** 카메라·모델 상태와 사용자 안내 문구 */

/** 카메라를 켜지 못한 이유 */
export type CameraFailure = 'denied' | 'noCamera' | 'busy' | 'unsupported' | 'ended' | 'cameraError'

/** 미리보기의 현재 단계 */
export type CameraPhase = 'starting' | 'loadingModel' | 'running' | 'modelError' | CameraFailure

/** getUserMedia가 던진 오류를 안내할 수 있는 이유로 바꾼다. */
export function cameraFailureOf(error: unknown): CameraFailure {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'denied'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'noCamera'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy'
    case 'NotSupportedError':
    case 'TypeError':
      return 'unsupported'
    default:
      return 'cameraError'
  }
}

export const PHASE_MESSAGE: Record<CameraPhase, string> = {
  starting: '카메라를 켜는 중이에요.',
  loadingModel: '자세 모델을 불러오는 중이에요. 처음에는 시간이 조금 걸려요.',
  running: '',
  modelError: '자세 모델을 불러오지 못했어요. 네트워크 연결을 확인해 주세요.',
  denied: '카메라 권한이 꺼져 있어요. 주소창의 카메라 아이콘에서 허용해 주세요.',
  noCamera: '연결된 카메라를 찾지 못했어요.',
  busy: '다른 프로그램이 카메라를 쓰고 있어요.',
  unsupported: '이 환경에서는 카메라를 쓸 수 없어요. HTTPS나 localhost에서만 동작해요.',
  ended: '카메라 연결이 끊겼어요.',
  cameraError: '카메라를 켜지 못했어요.',
}

/** 단계별 짧은 제목(단독 화면의 큰 문장용). 자세한 안내는 PHASE_MESSAGE가 맡는다. */
export const PHASE_HEADLINE: Record<CameraPhase, string> = {
  starting: '준비하는 중이에요',
  loadingModel: '준비하는 중이에요',
  running: '',
  modelError: '자세 모델을 불러오지 못했어요',
  denied: '카메라 권한이 필요해요',
  noCamera: '카메라를 찾지 못했어요',
  busy: '카메라를 다른 곳에서 쓰고 있어요',
  unsupported: '여기서는 카메라를 쓸 수 없어요',
  ended: '카메라 연결이 끊겼어요',
  cameraError: '카메라를 켜지 못했어요',
}

export function isFailure(phase: CameraPhase): boolean {
  return phase !== 'starting' && phase !== 'loadingModel' && phase !== 'running'
}

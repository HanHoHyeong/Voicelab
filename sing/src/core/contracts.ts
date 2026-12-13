/**
 * 오디오 엔진 계약. 화면 쪽 코드는 이 인터페이스에만 의존하고, 구현체는 createEngine()에서 받는다.
 * 구현체: core/mock/*(소리 없는 개발·검증용), audio/*(Web Audio 실제 구현).
 */

export type TransportState = 'stopped' | 'playing' | 'paused'

export interface LoopRange {
  /** 반복 구간 시작/끝(곡 시간, 초) */
  start: number
  end: number
  /** 매 회차 시작 전 카운트인 박 수. 0이면 바로 이어진다. */
  countInBeats?: number
  /** 반복 횟수. 생략하거나 null이면 무한 반복. 다 돌면 구간 끝에서 일시정지한다. */
  repeat?: number | null
}

export interface TransportEvents {
  state: TransportState
  /** 반복 구간 한 회차가 끝날 때. iteration은 방금 끝난 회차(1부터). */
  loop: { iteration: number; done: boolean }
  /** 곡이 끝까지 재생됐을 때 */
  end: undefined
}

export interface Transport {
  /** 곡 전체 길이(초) */
  readonly duration: number
  readonly state: TransportState
  /** 재생 속도 배율(1 = 원속도). 피치는 유지된다. */
  readonly rate: number
  /** 키 변경량(반음) */
  readonly transpose: number
  /**
   * 현재 곡 시간(초). 출력 지연이 보정된 "지금 들리는 위치"다.
   * 카운트인 중에는 구간 시작보다 작은 값이 나오고, isCountIn()이 true다.
   */
  now(): number
  isCountIn(): boolean
  play(): Promise<void>
  pause(): void
  /** 정지하고 처음(또는 반복 구간 시작)으로 돌아간다. */
  stop(): void
  seek(time: number): void
  setLoop(loop: LoopRange | null): void
  getLoop(): LoopRange | null
  setRate(rate: number): void
  setTranspose(semitones: number): void
  /** 0~1. 반주와 가이드 멜로디 음량. */
  setVolume(target: 'backing' | 'guide', volume: number): void
  on<K extends keyof TransportEvents>(event: K, handler: (payload: TransportEvents[K]) => void): () => void
  dispose(): void
}

export interface PitchFrame {
  /** 이 프레임이 해당하는 곡 시간(초). 입력 지연이 보정된 값. */
  time: number
  /** 부른 음높이(MIDI, 소수). 무성음·무음이면 null. */
  midi: number | null
  /** 검출 신뢰도 0~1 */
  clarity: number
  /** 음량 0~1 (RMS) */
  rms: number
}

export interface PitchSource {
  readonly kind: 'mic' | 'mock'
  /** 마이크 권한 요청 등 준비. 이미 시작했으면 아무 일도 하지 않는다. */
  start(): Promise<void>
  stop(): void
  subscribe(handler: (frame: PitchFrame) => void): () => void
}

export interface Engine {
  transport: Transport
  pitch: PitchSource
  /**
   * 녹화에 넣을 소리 트랙(반주와 마이크를 섞은 것). 소리를 내지 않는 엔진이면 null.
   * 가짜 목소리(pitch 'mock')를 쓰면 반주만 들어 있다.
   */
  recordingAudio(): MediaStream | null
  dispose(): void
}

export interface EngineOptions {
  /** 'mock'이면 멜로디를 따라 부르는 가짜 목소리를 낸다. 기본값은 URL의 ?pitch= 값, 없으면 구현체 기본. */
  pitch?: 'mic' | 'mock'
}

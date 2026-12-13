/**
 * 마이크 입력 지연 보정값(ms). 실행 중에 바꿀 수 있고 브라우저에 저장된다.
 *
 * 무엇을 보정하나:
 *   부른 소리가 마이크·OS·브라우저를 거쳐 엔진에 도착할 때까지 걸리는 시간이다.
 *   MicPitchSource는 PitchFrame.time을 계산할 때 이 값만큼 과거의 곡 시간을 쓴다.
 *   (분석 창 길이에서 오는 지연과 스피커 출력 지연은 엔진이 따로 계산해서 뺀다.
 *    출력 지연은 AudioContext.baseLatency + outputLatency를 쓴다.)
 *
 * 기본값 40ms:
 *   데스크톱 브라우저 + 유선/내장 마이크의 일반적인 입력 지연(대략 20~60ms)의 가운데 값이다.
 *   블루투스 마이크·이어폰은 100ms 넘게 더 걸리므로 반드시 다시 맞춰야 한다.
 *
 * 맞추는 방법(오디오 실험실 화면에 둘 다 있다):
 *   1. 자동 측정(calibration.ts의 measureInputLatency): 스피커로 클릭을 여러 번 내고 마이크로
 *      되받아 왕복 지연을 재고, 거기서 브라우저가 알려 준 출력 지연을 뺀 값을 보정값으로 쓴다.
 *      스피커 소리가 마이크에 들어가야 하므로 이어폰이면 마이크에 가까이 댄다.
 *   2. 수동: 가이드 멜로디를 따라 부르면서 부른 음 표시가 기준음보다 늦게(값을 올림) 또는
 *      먼저(값을 내림) 나오는지 보고 슬라이더로 맞춘다.
 */

export const DEFAULT_INPUT_LATENCY_MS = 40
export const MIN_INPUT_LATENCY_MS = -100
export const MAX_INPUT_LATENCY_MS = 400

const STORAGE_KEY = 'sw2.audio.inputLatencyMs'

let current: number | null = null
const listeners = new Set<(ms: number) => void>()

function clamp(ms: number): number {
  return Math.max(MIN_INPUT_LATENCY_MS, Math.min(ms, MAX_INPUT_LATENCY_MS))
}

function readStored(): number {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    const value = raw === null || raw === undefined ? NaN : Number(raw)
    return Number.isFinite(value) ? clamp(value) : DEFAULT_INPUT_LATENCY_MS
  } catch {
    return DEFAULT_INPUT_LATENCY_MS
  }
}

export function getInputLatencyMs(): number {
  current ??= readStored()
  return current
}

export function setInputLatencyMs(ms: number): void {
  if (!Number.isFinite(ms)) return
  current = clamp(ms)
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, String(current))
  } catch {
    // 저장소를 쓸 수 없으면 이번 실행 동안만 유지한다
  }
  for (const listener of listeners) listener(current)
}

export function resetInputLatencyMs(): void {
  setInputLatencyMs(DEFAULT_INPUT_LATENCY_MS)
}

export function onInputLatencyChange(listener: (ms: number) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

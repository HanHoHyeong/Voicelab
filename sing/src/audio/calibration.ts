import { acquireAudioContext, outputLatencyOf, releaseAudioContext, resumeAudioContext } from './audioContext'
import { openMicTap, type MicBlock } from './micInput'

/**
 * 입력 지연 자동 측정. 스피커로 짧은 클릭을 여러 번 내고 마이크로 되받아
 * "예약한 시각 → 마이크에 도착한 시각"의 왕복 지연을 잰다.
 *   입력 지연 보정값 = 왕복 지연 - 브라우저가 알려 준 출력 지연
 * 이렇게 정하면 브라우저의 출력 지연 추정이 틀렸더라도 그 오차가 보정값에 흡수돼서,
 * 결과적으로 PitchFrame.time(출력 지연 + 입력 지연을 뺀 시각)은 맞게 된다.
 */

export interface ClickDelayEstimate {
  /** 클릭마다 잰 지연(초). 못 찾은 클릭은 빠진다. */
  delays: number[]
  /** 지연의 중앙값(초). 하나도 못 찾으면 null. */
  median: number | null
  /** 중앙값 근처 값들의 최대-최소(초) */
  spread: number
  /** 중앙값 근처(±INLIER_RANGE)에 모인 클릭 수 */
  consistent: number
}

/** 클릭을 찾을 최대 지연(초). 클릭 간격보다 짧아야 한다. */
const MAX_DELAY = 0.5
/** 클릭으로 인정할 최소 세기: 잡음 바닥의 몇 배인가 */
const MIN_PEAK_OVER_NOISE = 8
const MIN_PEAK = 0.004
const INLIER_RANGE = 0.015

/**
 * 녹음에서 클릭이 도착한 지연을 구한다(순수 함수).
 * @param samples 녹음(모노)
 * @param clickTimes 클릭을 예약한 시각(초, 녹음 첫 샘플 기준)
 */
export function estimateClickDelay(samples: Float32Array, sampleRate: number, clickTimes: number[]): ClickDelayEstimate {
  // 1차 차분으로 저역(험, 직류)을 줄이고 클릭의 날카로운 시작을 키운다
  const edge = new Float32Array(samples.length)
  for (let i = 1; i < samples.length; i++) edge[i] = Math.abs(samples[i] - samples[i - 1])

  const firstClick = Math.max(0, Math.floor(Math.min(...clickTimes) * sampleRate))
  let noise = 0
  for (let i = 0; i < firstClick; i++) noise = Math.max(noise, edge[i])

  const delays: number[] = []
  for (const time of clickTimes) {
    const from = Math.max(0, Math.round(time * sampleRate))
    const to = Math.min(samples.length, from + Math.round(MAX_DELAY * sampleRate))
    let peak = 0
    for (let i = from; i < to; i++) peak = Math.max(peak, edge[i])
    if (peak < MIN_PEAK || peak < noise * MIN_PEAK_OVER_NOISE) continue
    for (let i = from; i < to; i++) {
      if (edge[i] >= peak * 0.5) {
        delays.push(i / sampleRate - time)
        break
      }
    }
  }
  if (delays.length === 0) return { delays, median: null, spread: 0, consistent: 0 }
  const sorted = [...delays].sort((a, b) => a - b)
  const median = sorted[sorted.length >> 1]
  const inliers = sorted.filter((delay) => Math.abs(delay - median) <= INLIER_RANGE)
  return { delays, median, spread: inliers[inliers.length - 1] - inliers[0], consistent: inliers.length }
}

export interface CalibrationResult {
  /** 스피커 → 마이크 왕복 지연(ms) */
  roundTripMs: number
  /** 브라우저가 알려 준 출력 지연(ms) */
  outputLatencyMs: number
  /** 입력 지연 보정값으로 쓸 값(ms). setInputLatencyMs()에 넘긴다. */
  inputLatencyMs: number
  /** 일관되게 잡힌 클릭 수 / 낸 클릭 수 */
  detected: number
  total: number
  /** 클릭 간 측정값의 흩어짐(ms). 작을수록 믿을 만하다. */
  spreadMs: number
}

const CLICK_COUNT = 8
const CLICK_INTERVAL = 0.6
const CLICK_LENGTH = 0.006
const CLICK_HZ = 2000

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 스피커와 마이크로 입력 지연을 잰다(약 6초). 사용자 제스처 뒤에 불러야 한다.
 * 스피커 소리가 마이크에 충분히 들어오지 않으면 Error로 reject한다.
 * 마이크를 열 수 없으면 MicError로 reject한다.
 */
export async function measureInputLatency(): Promise<CalibrationResult> {
  const context = acquireAudioContext()
  const blocks: MicBlock[] = []
  let close: (() => void) | null = null
  try {
    await resumeAudioContext(context)
    const tap = await openMicTap(context, 1024, (block) => blocks.push(block))
    close = () => tap.close()
    // 마이크가 열리고 입력이 안정될 때까지 잠깐 기다린다
    await wait(400)

    const first = context.currentTime + 0.3
    const clickAt: number[] = []
    for (let k = 0; k < CLICK_COUNT; k++) {
      const at = first + k * CLICK_INTERVAL
      clickAt.push(at)
      const oscillator = context.createOscillator()
      oscillator.frequency.value = CLICK_HZ
      const gain = context.createGain()
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.8, at + 0.0005)
      gain.gain.setValueAtTime(0.8, at + CLICK_LENGTH - 0.001)
      gain.gain.linearRampToValueAtTime(0, at + CLICK_LENGTH)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(at)
      oscillator.stop(at + CLICK_LENGTH + 0.01)
      oscillator.onended = () => gain.disconnect()
    }
    const outputLatency = outputLatencyOf(context)
    await wait((first - context.currentTime + CLICK_COUNT * CLICK_INTERVAL + MAX_DELAY) * 1000)
    tap.close()
    close = null

    if (blocks.length === 0) throw new Error('마이크에서 소리가 들어오지 않았습니다.')
    // 블록이 빠짐없이 이어졌다고 보고 첫 블록의 번호를 기준으로 삼는다
    const startFrame = blocks[0].startFrame
    const lastBlock = blocks[blocks.length - 1]
    const recording = new Float32Array(lastBlock.startFrame + lastBlock.samples.length - startFrame)
    for (const block of blocks) recording.set(block.samples, block.startFrame - startFrame)
    const recordingStart = startFrame / context.sampleRate

    const estimate = estimateClickDelay(
      recording,
      context.sampleRate,
      clickAt.map((at) => at - recordingStart),
    )
    if (estimate.median === null || estimate.consistent < CLICK_COUNT / 2) {
      throw new Error(
        '스피커 소리가 마이크에 충분히 들어오지 않아 측정하지 못했습니다. 음량을 올리거나 이어폰을 마이크에 가까이 대고 다시 해 주세요.',
      )
    }
    const roundTripMs = estimate.median * 1000
    const outputLatencyMs = outputLatency * 1000
    return {
      roundTripMs,
      outputLatencyMs,
      inputLatencyMs: roundTripMs - outputLatencyMs,
      detected: estimate.consistent,
      total: CLICK_COUNT,
      spreadMs: estimate.spread * 1000,
    }
  } finally {
    close?.()
    releaseAudioContext(context)
  }
}

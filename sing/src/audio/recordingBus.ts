import { outputLatencyOf } from './audioContext'
import { getInputLatencyMs } from './latency'

/**
 * 녹화용 소리 믹스. 반주 출력과 마이크를 한 트랙으로 섞어 MediaStream으로 내보낸다.
 * 이 믹스는 스피커로 나가지 않으므로 마이크 소리가 스피커로 되돌아가지 않는다.
 *
 * 시간 맞추기: 반주는 예약된 시각에 곧바로 이 믹스에 들어오지만, 부르는 사람은 출력 지연만큼 늦게 듣고
 * 그 목소리는 입력 지연만큼 더 늦게 들어온다. 그대로 섞으면 녹화본에서 목소리가 반주보다 늦는다.
 * 그래서 반주 쪽을 (출력 지연 + 입력 지연)만큼 늦춰 섞는다.
 */

export type RecordingSource = 'backing' | 'mic'

/** 녹화본에서 반주와 목소리의 음량 비. 실제 마이크로 들어 보고 조정할 값이다. */
const SOURCE_GAIN: Record<RecordingSource, number> = { backing: 1, mic: 1 }
/** 반주를 늦출 수 있는 최대 길이(초) */
const MAX_BACKING_DELAY = 1

interface Bus {
  inputs: Record<RecordingSource, GainNode>
  backingDelay: DelayNode
  destination: MediaStreamAudioDestinationNode
}

const buses = new WeakMap<AudioContext, Bus>()

/** 녹화본에서 목소리와 맞도록 반주를 늦출 길이(초) */
export function backingDelaySeconds(outputLatencySec: number, inputLatencyMs: number): number {
  const total = outputLatencySec + inputLatencyMs / 1000
  if (!Number.isFinite(total)) return 0
  return Math.max(0, Math.min(total, MAX_BACKING_DELAY))
}

function busOf(context: AudioContext): Bus {
  let bus = buses.get(context)
  if (!bus) {
    const destination = context.createMediaStreamDestination()
    const backing = context.createGain()
    backing.gain.value = SOURCE_GAIN.backing
    const mic = context.createGain()
    mic.gain.value = SOURCE_GAIN.mic
    const backingDelay = context.createDelay(MAX_BACKING_DELAY)
    backing.connect(backingDelay)
    backingDelay.connect(destination)
    mic.connect(destination)
    bus = { inputs: { backing, mic }, backingDelay, destination }
    buses.set(context, bus)
  }
  return bus
}

/** 출력 지연과 입력 지연 보정값이 바뀌었을 수 있으므로 반주를 늦추는 길이를 다시 맞춘다. */
function refreshDelay(context: AudioContext, bus: Bus): void {
  bus.backingDelay.delayTime.value = backingDelaySeconds(outputLatencyOf(context), getInputLatencyMs())
}

/**
 * 소리를 녹화 믹스에 물린다. 스피커로 가는 연결과는 따로다.
 * 돌려주는 함수를 부르면 이 연결만 끊는다.
 */
export function connectToRecording(context: AudioContext, node: AudioNode, source: RecordingSource): () => void {
  const input = busOf(context).inputs[source]
  node.connect(input)
  return () => {
    try {
      node.disconnect(input)
    } catch {
      // 이미 끊긴 노드
    }
  }
}

/** 녹화에 넣을 소리 트랙(반주 + 마이크). 물린 소리가 없으면 무음 트랙이다. */
export function recordingStreamOf(context: AudioContext): MediaStream {
  const bus = busOf(context)
  refreshDelay(context, bus)
  return bus.destination.stream
}

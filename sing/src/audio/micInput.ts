import { ensureWorkletModule } from './audioContext'
import { connectToRecording } from './recordingBus'
import tapProcessorUrl from './worklets/tap-processor.js?url'

/**
 * 마이크 입력 열기. 노래 음정 검출용이라 브라우저의 통화용 보정(에코 제거, 잡음 억제, 자동 음량)을 끈다.
 * 이 보정들은 지속음을 잡음으로 보고 깎거나 음량을 출렁이게 해서 음정 검출을 망친다.
 */

export type MicErrorCode = 'permission-denied' | 'no-device' | 'device-busy' | 'unsupported' | 'unknown'

const MIC_ERROR_MESSAGES: Record<MicErrorCode, string> = {
  'permission-denied': '마이크 사용 권한이 없습니다. 브라우저 주소창의 권한 설정에서 마이크를 허용해 주세요.',
  'no-device': '마이크를 찾지 못했습니다. 마이크가 연결돼 있는지 확인해 주세요.',
  'device-busy': '마이크를 열지 못했습니다. 다른 앱이 마이크를 쓰고 있는지 확인해 주세요.',
  unsupported: '이 환경에서는 마이크를 쓸 수 없습니다. https 또는 localhost에서 최신 브라우저로 열어 주세요.',
  unknown: '마이크를 시작하지 못했습니다.',
}

/** PitchSource.start()가 실패할 때 던지는 에러. 화면은 code로 경우를 나눠 안내한다. */
export class MicError extends Error {
  readonly code: MicErrorCode

  constructor(code: MicErrorCode, cause?: unknown) {
    super(MIC_ERROR_MESSAGES[code], { cause })
    this.name = 'MicError'
    this.code = code
  }
}

export function toMicError(error: unknown): MicError {
  if (error instanceof MicError) return error
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : ''
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new MicError('permission-denied', error)
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new MicError('no-device', error)
    case 'NotReadableError':
    case 'AbortError':
      return new MicError('device-busy', error)
    default:
      return new MicError('unknown', error)
  }
}

export interface MicBlock {
  /** 블록 첫 샘플의 번호. startFrame / sampleRate가 그 샘플이 들어온 AudioContext 시각이다. */
  startFrame: number
  samples: Float32Array
}

export interface MicTap {
  readonly stream: MediaStream
  /** 브라우저가 알려 주는 입력 장치 지연(초). 알려 주지 않으면 null. */
  readonly reportedLatency: number | null
  readonly label: string
  close(): void
}

export const MIC_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 1,
}

/**
 * 마이크를 열고 blockSize 샘플마다 onBlock을 부른다. 마이크 소리는 스피커로 내보내지 않고, 녹화 믹스에만 보낸다.
 * 실패하면 MicError로 reject한다.
 */
export async function openMicTap(
  context: AudioContext,
  blockSize: number,
  onBlock: (block: MicBlock) => void,
): Promise<MicTap> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) throw new MicError('unsupported')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS, video: false })
  } catch (error) {
    throw toMicError(error)
  }
  try {
    await ensureWorkletModule(context, tapProcessorUrl)
    const source = context.createMediaStreamSource(stream)
    const tap = new AudioWorkletNode(context, 'sw2-tap', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: { blockSize },
    })
    // 워크릿이 계속 처리되도록 출력에 물려 두되, 음량 0으로 소리는 내지 않는다
    const silent = context.createGain()
    silent.gain.value = 0
    source.connect(tap)
    connectToRecording(context, source, 'mic')
    tap.connect(silent)
    silent.connect(context.destination)
    tap.port.onmessage = (event: MessageEvent<MicBlock>) => onBlock(event.data)

    const track = stream.getAudioTracks()[0]
    const settings = track?.getSettings() as (MediaTrackSettings & { latency?: number }) | undefined
    return {
      stream,
      reportedLatency: typeof settings?.latency === 'number' ? settings.latency : null,
      label: track?.label ?? '',
      close() {
        tap.port.onmessage = null
        source.disconnect()
        tap.disconnect()
        silent.disconnect()
        for (const item of stream.getTracks()) item.stop()
      },
    }
  } catch (error) {
    for (const item of stream.getTracks()) item.stop()
    throw toMicError(error)
  }
}

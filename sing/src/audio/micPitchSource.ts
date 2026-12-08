import type { PitchFrame, PitchSource, Transport } from '../core/contracts'
import { acquireAudioContext, hasWebAudio, releaseAudioContext } from './audioContext'
import { getInputLatencyMs } from './latency'
import { MicError, openMicTap, toMicError, type MicBlock, type MicTap } from './micInput'
import { PitchTracker, type PitchOptions } from './pitchAnalysis'

/**
 * 마이크로 부른 음높이를 내는 PitchSource.
 * start() 뒤에는 transport가 멈춰 있어도 프레임을 계속 낸다(음역 테스트는 재생 없이 쓴다).
 * 목 소스(MockPitchSource)는 재생 중에만 프레임을 내므로, 화면에서 재생 여부를 가정하지 않는다.
 *
 * PitchFrame.time: 그 소리를 부르던 순간 귀에 들리던 곡 시간이다.
 *   부른 순간 = 분석 창 가운데가 엔진에 들어온 시각 - 입력 지연 보정값(latency.ts)
 *   그 순간의 곡 시간 = transport가 그 시각에 들려주던 위치(출력 지연 포함)
 * transport가 재생 중이 아니면 멈춰 있는 위치(transport.now())가 그대로 들어간다.
 */

/** 오디오 시각으로 곡 시간을 물어볼 수 있는 Transport(SongTransport가 구현한다) */
interface AudioTimeMapped {
  timeAtAudioTime(audioTime: number): number
}

function isAudioTimeMapped(transport: Transport): transport is Transport & AudioTimeMapped {
  return typeof (transport as Partial<AudioTimeMapped>).timeAtAudioTime === 'function'
}

interface Session {
  context: AudioContext
  tap: MicTap
  tracker: PitchTracker
}

export interface MicInfo {
  label: string
  sampleRate: number
  /** 브라우저가 알려 주는 입력 장치 지연(ms). 알려 주지 않으면 null. */
  reportedLatencyMs: number | null
}

export class MicPitchSource implements PitchSource {
  readonly kind = 'mic' as const
  private readonly transport: Transport
  private readonly options: PitchOptions
  private handlers = new Set<(frame: PitchFrame) => void>()
  private session: Session | null = null
  private starting: Promise<void> | null = null
  /** start()가 기다리는 동안 stop()이 불렸는지 가리는 번호 */
  private generation = 0

  constructor(transport: Transport, options: PitchOptions = {}) {
    this.transport = transport
    this.options = options
  }

  /**
   * 마이크 권한을 요청하고 검출을 시작한다. 이미 시작했으면 아무 일도 하지 않는다.
   * 실패하면 MicError(code: permission-denied | no-device | device-busy | unsupported | unknown)로 reject한다.
   */
  start(): Promise<void> {
    if (this.session) return Promise.resolve()
    if (this.starting) return this.starting
    const generation = ++this.generation
    const starting = this.open(generation).finally(() => {
      if (this.starting === starting) this.starting = null
    })
    this.starting = starting
    return starting
  }

  stop(): void {
    this.generation += 1
    this.starting = null
    const session = this.session
    this.session = null
    if (!session) return
    session.tap.close()
    releaseAudioContext(session.context)
  }

  subscribe(handler: (frame: PitchFrame) => void): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  /** 열려 있는 마이크 정보. 시작 전이면 null. */
  info(): MicInfo | null {
    const session = this.session
    if (!session) return null
    return {
      label: session.tap.label,
      sampleRate: session.context.sampleRate,
      reportedLatencyMs: session.tap.reportedLatency === null ? null : session.tap.reportedLatency * 1000,
    }
  }

  private async open(generation: number): Promise<void> {
    if (!hasWebAudio()) throw new MicError('unsupported')
    const context = acquireAudioContext()
    let tap: MicTap | null = null
    try {
      // 사용자 조작 없이 불렸다면 resume이 끝나지 않을 수 있으므로 기다리지 않는다.
      // 컨텍스트가 돌기 시작하면 그때부터 프레임이 나온다.
      void context.resume().catch(() => {})
      const tracker = new PitchTracker(context.sampleRate, this.options)
      tap = await openMicTap(context, tracker.hop, (block) => this.onBlock(block))
      if (generation !== this.generation) {
        tap.close()
        releaseAudioContext(context)
        return
      }
      this.session = { context, tap, tracker }
    } catch (error) {
      tap?.close()
      releaseAudioContext(context)
      throw toMicError(error)
    }
  }

  private onBlock(block: MicBlock): void {
    const session = this.session
    if (!session) return
    const { context, tracker } = session
    for (const tracked of tracker.push(block.samples, block.startFrame)) {
      const sungAt = tracked.centerFrame / context.sampleRate - getInputLatencyMs() / 1000
      const frame: PitchFrame = {
        time: this.songTimeAt(sungAt, context.currentTime),
        midi: tracked.midi,
        clarity: tracked.clarity,
        rms: tracked.rms,
      }
      for (const handler of [...this.handlers]) handler(frame)
    }
  }

  /** 오디오 시각 sungAt에 귀에 들리던 곡 시간 */
  private songTimeAt(sungAt: number, audioNow: number): number {
    const transport = this.transport
    if (isAudioTimeMapped(transport)) return transport.timeAtAudioTime(sungAt)
    // 다른 Transport 구현(목 등)과 함께 쓸 때: 현재 위치에서 지난 시간만큼 되돌린다
    if (transport.state !== 'playing') return transport.now()
    return transport.now() - Math.max(0, audioNow - sungAt) * transport.rate
  }
}

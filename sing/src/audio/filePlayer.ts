import type { SoundTouchNode } from '@soundtouchjs/audio-worklet'
import processorUrl from '@soundtouchjs/audio-worklet/processor?url'
import { ensureWorkletModule } from './audioContext'

/**
 * 음원 파일(MR, 가이드) 재생. 속도는 소스의 playbackRate로 바꾸고,
 * 그 때문에 따라 변한 음높이를 SoundTouch(AudioWorklet)가 되돌리면서 키 변경(반음)도 함께 건다.
 * 사용법은 @soundtouchjs/audio-worklet README의 "With AudioBufferSourceNode"를 따른다.
 */

export type SoundTouchNodeClass = typeof SoundTouchNode

/**
 * SoundTouch가 입력을 받아 출력으로 내보낼 때까지의 지연(초).
 * 이만큼 일찍 소스를 틀어야 다른 소리(가이드, 카운트인)와 시각이 맞는다.
 *
 * 측정(패키지 2.1.1, 48kHz): 박마다 클릭이 든 버퍼를 이 프로세서에 통과시켜 클릭이 얼마나 밀려
 * 나오는지 쟀다. OfflineAudioContext와 실제 AudioContext 모두 같은 값이 나온다.
 *   - 속도 1배·원키: 132.7ms로 일정하다(이때도 건너뛰지 않는다).
 *   - 속도 0.75~1.5배, 키 -6~+6: 대부분 115~140ms. 구간을 잘라 붙이는 방식(WSOLA)이라
 *     박마다 ±12ms쯤 흔들린다.
 *   - 속도 0.5배: 95~107ms로 더 짧다. 그래서 0.5배에서는 반주가 30ms쯤 일찍 나온다.
 * 설정에 따라 값을 바꾸면 재생 중 속도·키를 바꿀 때 위치를 건너뛰어야 하므로, 가운데 값 하나를 쓴다.
 */
export const SOUNDTOUCH_LATENCY = 0.13

/** 이음새에서 딸깍 소리가 나지 않게 넣는 페이드(초) */
const SEAM_FADE = 0.008

const bufferCache = new Map<string, Promise<AudioBuffer>>()
const processorReady = new WeakMap<BaseAudioContext, Promise<SoundTouchNodeClass>>()

/**
 * SoundTouch 모듈을 불러오고 프로세서를 컨텍스트에 등록한다.
 * 패키지가 AudioWorkletNode를 상속하므로 브라우저 밖(테스트)에서는 import만 해도 실패한다.
 * 그래서 파일 재생이 실제로 필요할 때 동적으로 불러온다.
 */
export function loadSoundTouch(context: BaseAudioContext): Promise<SoundTouchNodeClass> {
  let ready = processorReady.get(context)
  if (!ready) {
    ready = Promise.all([import('@soundtouchjs/audio-worklet'), ensureWorkletModule(context, processorUrl)]).then(
      ([module]) => module.SoundTouchNode,
    )
    ready.catch(() => processorReady.delete(context))
    processorReady.set(context, ready)
  }
  return ready
}

/** 음원을 내려받아 디코딩한다. 같은 주소는 한 번만 받는다. 사용자 제스처 전에도 부를 수 있다. */
export function loadAudioBuffer(url: string): Promise<AudioBuffer> {
  let pending = bufferCache.get(url)
  if (!pending) {
    pending = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`음원을 불러오지 못했습니다(${response.status}): ${url}`)
        return response.arrayBuffer()
      })
      .then((data) => new OfflineAudioContext(2, 1, 48000).decodeAudioData(data))
    pending.catch(() => bufferCache.delete(url))
    bufferCache.set(url, pending)
  }
  return pending
}

interface PlayingSource {
  source: AudioBufferSourceNode
  gain: GainNode
}

/** 재생 한 번(run) 동안 쓰는 파일 플레이어. 위치를 옮기거나 멈추면 버리고 새로 만든다. */
export class FilePlayer {
  private readonly context: BaseAudioContext
  private readonly buffer: AudioBuffer
  private readonly node: SoundTouchNode
  private readonly keepAlive: ConstantSourceNode
  private current: PlayingSource | null = null

  constructor(
    context: BaseAudioContext,
    NodeClass: SoundTouchNodeClass,
    buffer: AudioBuffer,
    destination: AudioNode,
    rate: number,
    transpose: number,
  ) {
    this.context = context
    this.buffer = buffer
    this.node = new NodeClass({ context })
    this.node.playbackRate.value = rate
    this.node.pitchSemitones.value = transpose
    this.node.connect(destination)
    // 입력이 끊기면 프로세서가 처리를 멈추고 안에 남은 소리를 붙잡고 있다가 나중에 내보낸다.
    // 무음 소스를 항상 물려 두어 흐름이 끊기지 않게 한다.
    this.keepAlive = context.createConstantSource()
    this.keepAlive.offset.value = 0
    this.keepAlive.connect(this.node)
    this.keepAlive.start()
  }

  /** 곡 시간 songStart가 오디오 시각 at에 들리도록 재생을 시작한다(이전 소스는 그 시각에 끊는다). */
  startAt(at: number, songStart: number, rate: number): void {
    this.stopAt(at)
    const now = this.context.currentTime
    let when = at - SOUNDTOUCH_LATENCY
    let offset = songStart
    if (offset < 0) {
      // 곡이 시작되기 전(카운트인이 곡 앞으로 넘어간 경우)에는 0초가 될 때까지 기다린다
      when += -offset / rate
      offset = 0
    }
    if (when < now) {
      offset += (now - when) * rate
      when = now
    }
    if (offset >= this.buffer.duration) return

    const source = this.context.createBufferSource()
    source.buffer = this.buffer
    source.playbackRate.value = rate
    const gain = this.context.createGain()
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(1, when + SEAM_FADE)
    source.connect(gain)
    gain.connect(this.node)
    source.start(when, offset)
    source.onended = () => gain.disconnect()
    this.current = { source, gain }
  }

  /** 오디오 시각 at에 소리가 끝나도록 지금 소스를 끊는다. */
  stopAt(at: number): void {
    const current = this.current
    if (!current) return
    this.current = null
    const end = Math.max(at - SOUNDTOUCH_LATENCY, this.context.currentTime + SEAM_FADE)
    current.gain.gain.setValueAtTime(1, end - SEAM_FADE)
    current.gain.gain.linearRampToValueAtTime(0, end)
    current.source.stop(end)
  }

  /** 오디오 시각 at부터 속도를 바꾼다. */
  setRate(rate: number, at: number): void {
    const when = Math.max(at - SOUNDTOUCH_LATENCY, this.context.currentTime)
    this.current?.source.playbackRate.setValueAtTime(rate, when)
    this.node.playbackRate.setValueAtTime(rate, when)
  }

  /** 오디오 시각 at부터 키를 바꾼다. */
  setTranspose(semitones: number, at: number): void {
    this.node.pitchSemitones.setValueAtTime(semitones, Math.max(at - SOUNDTOUCH_LATENCY, this.context.currentTime))
  }

  /** 프로세서가 내보내고 있는 소리 크기(RMS). 아직 측정값이 없으면 null. 검증용. */
  outputRms(): number | null {
    return this.node.metrics?.outputRms ?? null
  }

  dispose(): void {
    const now = this.context.currentTime
    try {
      this.current?.source.stop(now)
      this.keepAlive.stop(now)
    } catch {
      // 이미 멈춘 소스는 무시한다
    }
    this.current = null
    this.node.disconnect()
  }
}

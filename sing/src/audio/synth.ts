import { midiToHz } from '../core/music'
import type { VoiceKind } from './accompaniment'

/**
 * 합성 반주의 음색. 오실레이터 몇 개로 만드는 가벼운 소리다.
 * - pad: 코드 패드(삼각파 3음, 저역 통과)
 * - bass: 베이스(사인+삼각파, 튕기는 엔벨로프)
 * - guide: 가이드 멜로디(사인+약한 삼각파)
 * - hat/click: 하이햇(노이즈), 카운트인 클릭(짧은 사인)
 */

export interface Voice {
  /** at 시각에 소리가 완전히 끝나도록 끊는다(그 직전에 짧게 줄인다). */
  release(at: number): void
  /** at 시각부터 음높이를 cents만큼 옮긴다(키 변경). */
  retune(cents: number, at: number): void
  /** 곧바로 정리한다. 소리는 바깥(run gain)에서 이미 줄이고 있다고 본다. */
  kill(): void
}

export interface VoiceSpec {
  kind: VoiceKind
  /** 원키 MIDI */
  midis: number[]
  /** 세기 0~1 */
  level: number
  /** 키 변경량(cent) */
  cents: number
}

interface Timbre {
  peak: number
  attack: number
  release: number
}

const TIMBRE: Record<VoiceKind, Timbre> = {
  pad: { peak: 0.1, attack: 0.04, release: 0.06 },
  bass: { peak: 0.4, attack: 0.006, release: 0.04 },
  guide: { peak: 0.3, attack: 0.012, release: 0.03 },
}

/** 가장 짧은 페이드(초). 이보다 짧게 끊으면 딸깍 소리가 난다. */
const MIN_FADE = 0.005

export function startVoice(context: BaseAudioContext, destination: AudioNode, spec: VoiceSpec, at: number): Voice {
  const timbre = TIMBRE[spec.kind]
  const startAt = Math.max(at, context.currentTime)
  const peak = timbre.peak * spec.level

  const envelope = context.createGain()
  const releaseGain = context.createGain()
  envelope.gain.setValueAtTime(0, startAt)
  envelope.gain.linearRampToValueAtTime(peak, startAt + timbre.attack)
  if (spec.kind === 'bass') envelope.gain.setTargetAtTime(peak * 0.5, startAt + timbre.attack, 0.35)
  envelope.connect(releaseGain)
  releaseGain.connect(destination)

  let input: AudioNode = envelope
  if (spec.kind === 'pad') {
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 1600
    filter.Q.value = 0.5
    filter.connect(envelope)
    input = filter
  }

  const oscillators: OscillatorNode[] = []
  const addOscillator = (type: OscillatorType, midi: number, gain: number) => {
    const oscillator = context.createOscillator()
    oscillator.type = type
    oscillator.frequency.value = midiToHz(midi)
    oscillator.detune.value = spec.cents
    if (gain === 1) {
      oscillator.connect(input)
    } else {
      const mix = context.createGain()
      mix.gain.value = gain
      oscillator.connect(mix)
      mix.connect(input)
    }
    oscillator.start(startAt)
    oscillators.push(oscillator)
  }
  for (const midi of spec.midis) {
    if (spec.kind === 'pad') {
      addOscillator('triangle', midi, 1)
    } else {
      addOscillator('sine', midi, 1)
      addOscillator('triangle', midi, spec.kind === 'bass' ? 0.3 : 0.25)
    }
  }

  let ended = false
  const stopAt = (time: number) => {
    for (const oscillator of oscillators) oscillator.stop(time)
  }
  if (oscillators.length > 0) {
    oscillators[0].onended = () => releaseGain.disconnect()
  }

  return {
    release(endAt) {
      if (ended) return
      ended = true
      const from = Math.max(startAt, endAt - timbre.release, context.currentTime)
      const to = Math.max(from + MIN_FADE, endAt)
      releaseGain.gain.setValueAtTime(1, from)
      releaseGain.gain.linearRampToValueAtTime(0, to)
      stopAt(to + 0.01)
    },
    retune(cents, time) {
      if (ended) return
      for (const oscillator of oscillators) oscillator.detune.setValueAtTime(cents, Math.max(time, context.currentTime))
    },
    kill() {
      if (ended) return
      ended = true
      stopAt(context.currentTime + 0.06)
    },
  }
}

/** 하이햇에 쓸 흰 소음 버퍼 */
export function createNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * 0.25)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}

export function playHat(
  context: BaseAudioContext,
  destination: AudioNode,
  noise: AudioBuffer,
  at: number,
  level: number,
): void {
  const startAt = Math.max(at, context.currentTime)
  const source = context.createBufferSource()
  source.buffer = noise
  const filter = context.createBiquadFilter()
  filter.type = 'highpass'
  filter.frequency.value = 7000
  const gain = context.createGain()
  gain.gain.setValueAtTime(0.11 * level, startAt)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.035)
  source.connect(filter)
  filter.connect(gain)
  gain.connect(destination)
  source.start(startAt, Math.random() * 0.1, 0.06)
  source.onended = () => gain.disconnect()
}

/** 카운트인 클릭. level이 1이면 첫 박(높은 음). */
export function playClick(context: BaseAudioContext, destination: AudioNode, at: number, level: number): void {
  const startAt = Math.max(at, context.currentTime)
  const oscillator = context.createOscillator()
  oscillator.type = 'sine'
  oscillator.frequency.value = level >= 1 ? 1568 : 1047
  const gain = context.createGain()
  gain.gain.setValueAtTime(0, startAt)
  gain.gain.linearRampToValueAtTime(0.45, startAt + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.06)
  oscillator.connect(gain)
  gain.connect(destination)
  oscillator.start(startAt)
  oscillator.stop(startAt + 0.08)
  oscillator.onended = () => gain.disconnect()
}

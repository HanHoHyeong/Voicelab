import { midiToHz } from '../../core/music'
import type { Voice } from './measure'

/** 지금 들려주는 기준음. 테스트용 가짜 목소리가 이것을 "듣고" 따라 부른다. */
export interface ReferenceCue {
  midi: number
  /** 어떤 목소리로 따라 부르라고 안내하는 단계인지 */
  voice: Voice
  durationMs: number
}

type CueListener = (cue: ReferenceCue) => void

const ATTACK_SEC = 0.02
const RELEASE_SEC = 0.08
const PEAK_GAIN = 0.22

/**
 * 음역 테스트의 기준음을 내는 간단한 오실레이터.
 * 오디오 엔진과 따로 도는 작은 AudioContext를 쓴다(엔진의 재생·키 변경과 무관해야 하므로).
 */
export class ReferenceTone {
  private context: AudioContext | null = null
  private current: { oscillators: OscillatorNode[]; gain: GainNode } | null = null
  private listeners = new Set<CueListener>()

  /** 사용자 동작(버튼 클릭) 안에서 불러 소리를 낼 수 있게 준비한다. */
  unlock(): void {
    try {
      this.context ??= new AudioContext()
      if (this.context.state === 'suspended') void this.context.resume()
    } catch {
      // 소리를 낼 수 없는 환경이어도 측정 흐름은 계속된다.
      this.context = null
    }
  }

  play(cue: ReferenceCue): void {
    this.stop()
    for (const listener of this.listeners) listener(cue)
    this.unlock()
    const context = this.context
    if (!context) return
    const now = context.currentTime
    const end = now + cue.durationMs / 1000
    const gain = context.createGain()
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(PEAK_GAIN, now + ATTACK_SEC)
    gain.gain.setValueAtTime(PEAK_GAIN, Math.max(now + ATTACK_SEC, end - RELEASE_SEC))
    gain.gain.linearRampToValueAtTime(0, end)
    gain.connect(context.destination)

    // 낮은 음도 작은 스피커에서 들리도록 한 옥타브 위 배음을 조금 섞는다.
    const base = context.createOscillator()
    base.type = 'triangle'
    base.frequency.value = midiToHz(cue.midi)
    base.connect(gain)
    const overtone = context.createOscillator()
    overtone.type = 'sine'
    overtone.frequency.value = midiToHz(cue.midi + 12)
    const overtoneGain = context.createGain()
    overtoneGain.gain.value = 0.25
    overtone.connect(overtoneGain).connect(gain)

    const oscillators = [base, overtone]
    for (const oscillator of oscillators) {
      oscillator.start(now)
      oscillator.stop(end + 0.02)
    }
    const playing = { oscillators, gain }
    this.current = playing
    base.onended = () => {
      gain.disconnect()
      if (this.current === playing) this.current = null
    }
  }

  stop(): void {
    const playing = this.current
    if (!playing) return
    this.current = null
    for (const oscillator of playing.oscillators) {
      try {
        oscillator.stop()
      } catch {
        // 이미 멈춘 오실레이터
      }
    }
    playing.gain.disconnect()
  }

  /** 기준음을 낼 때마다 알림을 받는다. */
  onCue(listener: CueListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    this.stop()
    this.listeners.clear()
    void this.context?.close()
    this.context = null
  }
}

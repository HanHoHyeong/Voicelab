import { secondsPerBeat } from '../core/music'
import type { Song } from '../core/types'

/**
 * 합성 반주의 "악보": 곡 데이터(코드 진행, 멜로디)에서 낼 소리의 목록을 만든다.
 * 시간은 전부 곡 시간(초), 음높이는 원키 MIDI다. Web Audio에 의존하지 않는 순수 로직이다.
 */

/** 길게 울리는 소리(시작과 끝을 따로 예약한다) */
export type VoiceKind = 'pad' | 'bass' | 'guide'

export interface VoiceEvent {
  id: string
  kind: VoiceKind
  start: number
  end: number
  /** 동시에 울리는 음(원키 MIDI) */
  midis: number[]
  /** 세기 0~1 */
  level: number
}

/** 짧게 치고 끝나는 소리 */
export interface HitEvent {
  time: number
  /** 세기 0~1 */
  level: number
}

export interface Score {
  /** 시작 시각 오름차순 */
  voices: VoiceEvent[]
  duration: number
  beat: number
  beatsPerBar: number
}

/** 베이스를 다시 튕기는 간격(박) */
const BASS_PULSE_BEATS = 2
/** 다음 음과 겹치지 않게 베이스 끝을 당기는 양(초) */
const BASS_GAP = 0.02

export function buildScore(song: Song): Score {
  const beat = secondsPerBeat(song.bpm)
  const voices: VoiceEvent[] = []

  song.chords?.forEach((chord, index) => {
    const third = chord.quality === 'maj' ? 4 : 3
    const chordEnd = chord.start + chord.duration
    voices.push({
      id: `pad:${index}`,
      kind: 'pad',
      start: chord.start,
      end: chordEnd,
      midis: [chord.root + 12, chord.root + 12 + third, chord.root + 19],
      level: 1,
    })
    const pulse = BASS_PULSE_BEATS * beat
    for (let n = 0; chord.start + n * pulse < chordEnd - 1e-6; n++) {
      const start = chord.start + n * pulse
      voices.push({
        id: `bass:${index}:${n}`,
        kind: 'bass',
        start,
        end: Math.min(start + pulse, chordEnd) - BASS_GAP,
        midis: [chord.root],
        level: n === 0 ? 1 : 0.75,
      })
    }
  })

  song.notes.forEach((note, index) => {
    voices.push({
      id: `guide:${index}`,
      kind: 'guide',
      start: note.start,
      end: note.start + note.duration,
      midis: [note.midi],
      level: 0.45 + 0.55 * (note.dynamics ?? 0.6),
    })
  })

  voices.sort((a, b) => a.start - b.start)
  return { voices, duration: song.duration, beat, beatsPerBar: song.beatsPerBar }
}

/** [from, to) 안에서 시작하는 소리 */
export function voicesStartingIn(score: Score, from: number, to: number): VoiceEvent[] {
  return score.voices.filter((voice) => voice.start >= from && voice.start < to)
}

/** time 이전에 시작해서 time에도 아직 울리고 있는 소리(재생을 중간에서 시작할 때 이어 붙인다) */
export function voicesSoundingAt(score: Score, time: number): VoiceEvent[] {
  return score.voices.filter((voice) => voice.start < time && voice.end > time + 0.02)
}

/**
 * [from, to) 안의 하이햇(8분음표 격자). 박 머리는 세게, 뒷박은 여리게.
 * 격자 번호로 계산하므로 이웃한 창 사이에서 빠지거나 겹치지 않는다.
 */
export function hatsIn(score: Score, from: number, to: number): HitEvent[] {
  const step = score.beat / 2
  const first = Math.max(0, Math.ceil(from / step - 1e-9))
  const last = Math.ceil(Math.min(to, score.duration) / step - 1e-9)
  const hits: HitEvent[] = []
  for (let k = first; k < last; k++) {
    const onBeat = k % 2 === 0
    const onBar = k % (2 * score.beatsPerBar) === 0
    hits.push({ time: k * step, level: onBar ? 1 : onBeat ? 0.7 : 0.4 })
  }
  return hits
}

/**
 * [from, to) 안의 카운트인 클릭. times(카운트인 박 시각, 오름차순)마다 한 번씩 치고,
 * 첫 박을 세게 친다.
 */
export function countInClicksIn(times: number[], from: number, to: number): HitEvent[] {
  const hits: HitEvent[] = []
  times.forEach((time, index) => {
    if (time >= from - 1e-9 && time < to - 1e-9) hits.push({ time, level: index === 0 ? 1 : 0.7 })
  })
  return hits
}

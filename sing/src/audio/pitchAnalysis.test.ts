import { describe, expect, it } from 'vitest'
import { hzToMidi } from '../core/music'
import { JumpFilter, PitchTracker, type TrackedFrame } from './pitchAnalysis'

const SAMPLE_RATE = 48000

interface ToneOptions {
  seconds: number
  /** 시각(초) → 주파수(Hz) */
  hz: (time: number) => number
  amplitude?: number
  /** 배음 세기(기본음 대비). 목소리처럼 배음을 섞는다. */
  harmonics?: number[]
  noise?: number
}

/** 주파수가 변하는 소리를 위상 누적으로 합성한다 */
function tone({ seconds, hz, amplitude = 0.3, harmonics = [], noise = 0 }: ToneOptions): Float32Array {
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE))
  let phase = 0
  let seed = 1
  for (let i = 0; i < out.length; i++) {
    phase += (2 * Math.PI * hz(i / SAMPLE_RATE)) / SAMPLE_RATE
    let sample = Math.sin(phase)
    harmonics.forEach((level, index) => {
      sample += level * Math.sin(phase * (index + 2))
    })
    seed = (seed * 1664525 + 1013904223) >>> 0
    out[i] = amplitude * sample + noise * (seed / 2 ** 31 - 1)
  }
  return out
}

/** 마이크 워크릿처럼 일정한 블록으로 잘라 넣는다 */
function track(samples: Float32Array, blockSize = 960, tracker = new PitchTracker(SAMPLE_RATE)): TrackedFrame[] {
  const frames: TrackedFrame[] = []
  for (let offset = 0; offset < samples.length; offset += blockSize) {
    frames.push(...tracker.push(samples.subarray(offset, offset + blockSize), offset))
  }
  return frames
}

const voiced = (frames: TrackedFrame[]) => frames.filter((frame) => frame.midi !== null) as (TrackedFrame & { midi: number })[]

describe('PitchTracker', () => {
  it('emits about 50 frames per second, timed at the centre of each window', () => {
    const frames = track(tone({ seconds: 1, hz: () => 220 }))
    // 첫 창(2048샘플)이 찰 때까지는 프레임이 없다
    expect(frames.length).toBeGreaterThanOrEqual(47)
    expect(frames.length).toBeLessThanOrEqual(50)
    expect(frames[1].centerFrame - frames[0].centerFrame).toBe(960)
    expect(frames[0].centerFrame).toBe(2880 - 1024)
  })

  it('detects a steady 220Hz tone as A3 within a few cents', () => {
    const frames = voiced(track(tone({ seconds: 0.5, hz: () => 220, harmonics: [0.5, 0.3, 0.2] })))
    expect(frames.length).toBeGreaterThan(15)
    for (const frame of frames) {
      expect(Math.abs(frame.midi - 57)).toBeLessThan(0.05)
      expect(frame.clarity).toBeGreaterThan(0.9)
      expect(frame.rms).toBeGreaterThan(0.1)
    }
  })

  it('follows vibrato around 220Hz instead of flattening it', () => {
    const depthSemitones = 0.5
    const vibratoHz = 5.5
    const hz = (time: number) => 220 * 2 ** ((depthSemitones * Math.sin(2 * Math.PI * vibratoHz * time)) / 12)
    const frames = voiced(track(tone({ seconds: 2, hz, harmonics: [0.4, 0.2] })))
    expect(frames.length).toBeGreaterThan(90)
    const midis = frames.map((frame) => frame.midi)
    const mean = midis.reduce((sum, midi) => sum + midi, 0) / midis.length
    expect(mean).toBeCloseTo(57, 1)
    // 창 길이만큼 평균되므로 깊이가 조금 줄지만, 떨림은 뚜렷이 남아야 한다
    expect(Math.max(...midis) - 57).toBeGreaterThan(0.3)
    expect(57 - Math.min(...midis)).toBeGreaterThan(0.3)
    expect(Math.max(...midis) - 57).toBeLessThan(0.6)
    // 각 프레임은 창 가운데 시각의 실제 음높이와 가깝다
    for (const frame of frames) {
      const actual = hzToMidi(hz(frame.centerFrame / SAMPLE_RATE))
      expect(Math.abs(frame.midi - actual)).toBeLessThan(0.2)
    }
  })

  it('covers the vocal range and rejects pitches outside it', () => {
    for (const hz of [82.4, 440, 880]) {
      const frames = voiced(track(tone({ seconds: 0.4, hz: () => hz, harmonics: [0.3] })))
      expect(frames.length, `${hz}Hz`).toBeGreaterThan(8)
      expect(frames.at(-1)!.midi).toBeCloseTo(hzToMidi(hz), 1)
    }
    for (const hz of [40, 1800]) {
      expect(voiced(track(tone({ seconds: 0.4, hz: () => hz }))), `${hz}Hz`).toHaveLength(0)
    }
  })

  it('reports silence and noise as unvoiced', () => {
    expect(voiced(track(new Float32Array(SAMPLE_RATE / 2)))).toHaveLength(0)
    const quiet = track(tone({ seconds: 0.4, hz: () => 220, amplitude: 0.001 }))
    expect(voiced(quiet)).toHaveLength(0)
    const noise = track(tone({ seconds: 0.5, hz: () => 220, amplitude: 0, noise: 0.3 }))
    expect(voiced(noise)).toHaveLength(0)
    expect(noise[0].rms).toBeGreaterThan(0.1)
  })

  it('still finds the pitch of a tone with some noise on top', () => {
    const frames = voiced(track(tone({ seconds: 0.5, hz: () => 330, harmonics: [0.4], noise: 0.02 })))
    expect(frames.length).toBeGreaterThan(15)
    expect(frames.at(-1)!.midi).toBeCloseTo(hzToMidi(330), 1)
  })

  it('gives the same frames whatever the block size', () => {
    const samples = tone({ seconds: 0.4, hz: () => 262 })
    const a = track(samples, 960)
    const b = track(samples, 128)
    expect(b.map((frame) => frame.centerFrame)).toEqual(a.map((frame) => frame.centerFrame))
    expect(b.at(-1)!.midi).toBeCloseTo(a.at(-1)!.midi!, 5)
  })

  it('starts over when the input stream has a gap', () => {
    const tracker = new PitchTracker(SAMPLE_RATE)
    const samples = tone({ seconds: 0.2, hz: () => 220 })
    track(samples, 960, tracker)
    // 번호가 건너뛴 블록이 오면 창을 다시 채울 때까지 프레임이 없다
    expect(tracker.push(samples.subarray(0, 960), 500000)).toHaveLength(0)
    expect(tracker.push(samples.subarray(960, 1920), 500960)).toHaveLength(0)
  })
})

describe('JumpFilter', () => {
  it('passes normal movement through unchanged', () => {
    const filter = new JumpFilter()
    for (const midi of [60, 60.2, 60.4, 61, 62, 63.5, 64]) expect(filter.next(midi)).toBe(midi)
  })

  it('pulls a one-frame octave error back to the right octave', () => {
    const filter = new JumpFilter()
    for (const midi of [57, 57.1, 57, 56.9]) filter.next(midi)
    expect(filter.next(69.05)).toBeCloseTo(57.05)
    expect(filter.next(45.1)).toBeCloseTo(57.1)
    expect(filter.next(57)).toBe(57)
  })

  it('replaces a stray non-octave glitch with the median', () => {
    const filter = new JumpFilter()
    for (const midi of [57, 57.1, 57, 56.9]) filter.next(midi)
    expect(filter.next(66)).toBe(57)
  })

  it('follows a real leap within three frames', () => {
    const filter = new JumpFilter()
    for (const midi of [57, 57, 57, 57, 57]) filter.next(midi)
    const out = [69, 69, 69, 69].map((midi) => filter.next(midi))
    expect(out.slice(0, 2)).toEqual([57, 57])
    expect(out.slice(2)).toEqual([69, 69])
  })

  it('forgets the old pitch after a pause, so a new note in another octave is not corrected', () => {
    const filter = new JumpFilter()
    for (const midi of [57, 57, 57, 57, 57]) filter.next(midi)
    for (let i = 0; i < 5; i++) expect(filter.next(null)).toBeNull()
    expect(filter.next(69)).toBe(69)
  })
})

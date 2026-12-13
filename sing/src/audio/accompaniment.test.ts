import { describe, expect, it } from 'vitest'
import { demoSong } from '../data/demoSong'
import { buildScore, countInClicksIn, hatsIn, voicesSoundingAt, voicesStartingIn } from './accompaniment'
import { estimateClickDelay } from './calibration'
import { encodeWav, renderTestBacking } from './wav'

const score = buildScore(demoSong)
const beat = 60 / demoSong.bpm

describe('accompaniment score', () => {
  it('builds a pad and bass pulses for every chord and a guide voice for every note', () => {
    const count = (kind: string) => score.voices.filter((voice) => voice.kind === kind).length
    expect(count('pad')).toBe(demoSong.chords!.length)
    expect(count('bass')).toBe(demoSong.chords!.length * 2)
    expect(count('guide')).toBe(demoSong.notes.length)
    const firstPad = score.voices.find((voice) => voice.kind === 'pad')!
    // C 장3화음: 근음 한 옥타브 위에서 쌓는다
    expect(firstPad.midis).toEqual([60, 64, 67])
    for (let i = 1; i < score.voices.length; i++) {
      expect(score.voices[i].start).toBeGreaterThanOrEqual(score.voices[i - 1].start)
    }
  })

  it('schedules every voice exactly once across adjacent windows', () => {
    const seen = new Map<string, number>()
    const step = 0.1234
    for (let from = 0; from < demoSong.duration; from += step) {
      for (const voice of voicesStartingIn(score, from, from + step)) {
        seen.set(voice.id, (seen.get(voice.id) ?? 0) + 1)
      }
    }
    expect(seen.size).toBe(score.voices.length)
    expect([...seen.values()].every((n) => n === 1)).toBe(true)
  })

  it('finds the voices already sounding when playback starts mid-song', () => {
    const phrase = demoSong.phrases[0]
    const sounding = voicesSoundingAt(score, phrase.start + 0.2)
    expect(sounding.map((voice) => voice.kind).sort()).toEqual(['bass', 'guide', 'pad'])
    // 소절이 막 시작하는 순간에는 그때 시작하는 음은 들어가지 않는다(시작 쪽에서 따로 예약한다)
    expect(voicesSoundingAt(score, 0)).toEqual([])
  })

  it('puts hats on an eighth-note grid without gaps or repeats between windows', () => {
    const times: number[] = []
    let from = 0
    for (const width of [0.11, 0.37, 0.05, 0.2, 1.3, 0.375, 0.375, 0.9]) {
      times.push(...hatsIn(score, from, from + width).map((hit) => hit.time))
      from += width
    }
    const expected = Array.from({ length: Math.ceil(from / (beat / 2) - 1e-9) }, (_, k) => (k * beat) / 2)
    expect(times).toEqual(expected)
    const [downbeat, offbeat, onbeat] = hatsIn(score, 0, beat * 1.5)
    expect(downbeat.level).toBeGreaterThan(onbeat.level)
    expect(onbeat.level).toBeGreaterThan(offbeat.level)
    expect(hatsIn(score, demoSong.duration - 0.01, demoSong.duration + 5)).toEqual([])
  })

  it('places a count-in click at each given time, accenting the first', () => {
    const start = demoSong.phrases[0].start
    const times = [4, 3, 2, 1].map((k) => start - k * beat)
    const clicks = countInClicksIn(times, start - 4 * beat, start)
    expect(clicks.map((click) => click.time)).toEqual(times)
    expect(clicks.map((click) => click.level)).toEqual([1, 0.7, 0.7, 0.7])
    // 창을 나눠도 한 번씩만
    const split = [
      ...countInClicksIn(times, start - 4 * beat, start - 2 * beat),
      ...countInClicksIn(times, start - 2 * beat, start + 1),
    ]
    expect(split).toEqual(clicks)
  })
})

describe('calibration: click delay estimate', () => {
  const sampleRate = 48000

  function recording(delay: number, clickTimes: number[], noise = 0.002): Float32Array {
    const out = new Float32Array(sampleRate * 3)
    let seed = 7
    for (let i = 0; i < out.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0
      out[i] = noise * (seed / 2 ** 31 - 1)
    }
    for (const time of clickTimes) {
      const from = Math.round((time + delay) * sampleRate)
      for (let i = 0; i < 288; i++) out[from + i] += 0.3 * Math.sin((2 * Math.PI * 2000 * i) / sampleRate)
    }
    return out
  }

  it('recovers the round-trip delay of recorded clicks', () => {
    const clickTimes = [0.5, 1.1, 1.7, 2.3]
    const estimate = estimateClickDelay(recording(0.123, clickTimes), sampleRate, clickTimes)
    expect(estimate.consistent).toBe(4)
    expect(estimate.median! * 1000).toBeCloseTo(123, 0)
    expect(estimate.spread * 1000).toBeLessThan(1)
  })

  it('finds nothing when the clicks never reached the microphone', () => {
    const clickTimes = [0.5, 1.1, 1.7, 2.3]
    const estimate = estimateClickDelay(recording(0.1, [], 0.01), sampleRate, clickTimes)
    expect(estimate.median).toBeNull()
    expect(estimate.consistent).toBe(0)
  })
})

describe('wav', () => {
  it('encodes 16-bit PCM with a valid header', () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1, 2])
    const view = new DataView(encodeWav([samples], 22050))
    const text = (offset: number) => String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)))
    expect(text(0)).toBe('RIFF')
    expect(text(8)).toBe('WAVE')
    expect(text(36)).toBe('data')
    expect(view.getUint32(4, true)).toBe(36 + 12)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(22050)
    expect(view.getUint32(40, true)).toBe(12)
    expect(view.getInt16(46, true)).toBe(16384)
    expect(view.getInt16(50, true)).toBe(32767)
    // 범위를 넘는 값은 잘린다
    expect(view.getInt16(54, true)).toBe(32767)
  })

  it('renders a test backing track the length of the song with a click on each beat', () => {
    const sampleRate = 8000
    const samples = renderTestBacking(demoSong, sampleRate)
    expect(samples.length).toBe(Math.ceil(demoSong.duration * sampleRate))
    let peak = 0
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
    expect(peak).toBeGreaterThan(0.2)
    expect(peak).toBeLessThanOrEqual(1)
    // 코드를 빼면 박 머리의 클릭만 남는다
    const clicks = renderTestBacking({ ...demoSong, chords: [] }, sampleRate)
    const energy = (from: number) => {
      let sum = 0
      for (let i = 0; i < 80; i++) sum += clicks[Math.round(from * sampleRate) + i] ** 2
      return sum
    }
    expect(energy(beat * 9)).toBeGreaterThan(0.1)
    expect(energy(beat * 9.5)).toBe(0)
  })
})

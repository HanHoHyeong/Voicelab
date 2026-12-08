import { describe, expect, it } from 'vitest'
import { demoSong } from '../data/demoSong'
import { mockSungMidi } from './mock/mockPitchSource'
import { MockTransport } from './mock/mockTransport'
import {
  beatPositionAt,
  beatTimeOf,
  centsOffIgnoringOctave,
  countInTimes,
  hzToMidi,
  loopEntryTime,
  midiToNoteName,
  noteAt,
  secondsPerBeat,
  songPitchRange,
} from './music'

describe('music', () => {
  it('converts between Hz, MIDI and note names', () => {
    expect(hzToMidi(440)).toBeCloseTo(69)
    expect(midiToNoteName(60)).toBe('C4')
    expect(midiToNoteName(69.4)).toBe('A4')
  })

  it('ignores octave when asked', () => {
    expect(centsOffIgnoringOctave(48.2, 60)).toBeCloseTo(20)
    expect(centsOffIgnoringOctave(71.5, 60)).toBeCloseTo(-50)
  })
})

describe('beat grid', () => {
  // 120 BPM 4/4인데 실제 녹음처럼 둘째 마디만 조금 늘어진다(박 0.5초, 둘째 마디는 0.525초)
  const live = { bpm: 120, beatsPerBar: 4, bars: [0.4, 2.4, 4.5, 6.5] }
  const even = { bpm: 120, beatsPerBar: 4 }
  const expectTimes = (actual: number[], expected: number[]) => {
    expect(actual).toHaveLength(expected.length)
    actual.forEach((time, index) => expect(time).toBeCloseTo(expected[index]))
  }

  it('puts beats on the bar times and divides each bar evenly', () => {
    expect(beatPositionAt(live, 0.4)).toBeCloseTo(0)
    expect(beatPositionAt(live, 2.4)).toBeCloseTo(4)
    expect(beatPositionAt(live, 2.925)).toBeCloseTo(5)
    // 첫 마디 앞과 마지막 마디 뒤는 가장 가까운 마디 길이로 늘인다
    expect(beatPositionAt(live, 0)).toBeCloseTo(-0.8)
    expect(beatPositionAt(live, 7.5)).toBeCloseTo(14)
    for (const beat of [-2, 0, 3.5, 5, 12, 15]) expect(beatPositionAt(live, beatTimeOf(live, beat))).toBeCloseTo(beat)
    // 마디 시각이 없으면 0초에서 시작하는 bpm 격자
    expect(beatTimeOf(even, 3)).toBeCloseTo(1.5)
    expect(beatPositionAt(even, 1.25)).toBeCloseTo(2.5)
  })

  it('ends the count-in on the beat before the first note', () => {
    // 박에 맞춰 들어오면 그 박 앞 네 박을 센다(늘어진 마디도 그대로 따른다)
    expectTimes(countInTimes(live, 4.5, 4), [2.4, 2.925, 3.45, 3.975])
    // 박보다 조금 늦게 들어와도 같은 박으로 본다
    expectTimes(countInTimes(live, 4.6, 4), [2.4, 2.925, 3.45, 3.975])
    // 박보다 조금 일찍(당겨서) 들어오면 그 박 앞까지만 센다
    expectTimes(countInTimes(live, 4.4, 4), [2.4, 2.925, 3.45, 3.975])
    // 박 사이에서 들어오면(못갖춘마디) 첫 음 바로 앞 박에서 끝난다
    expectTimes(countInTimes(live, 3.7, 4), [1.9, 2.4, 2.925, 3.45])
    expect(countInTimes(live, 4.5, 0)).toEqual([])
  })

  it('starts each loop round on the first count-in beat', () => {
    expect(loopEntryTime(live, { start: 4.5, countInBeats: 2 })).toBeCloseTo(3.45)
    // 고른 박 곡은 구간 시작에서 박 수만큼 앞
    expect(loopEntryTime(even, { start: 2, countInBeats: 4 })).toBeCloseTo(2 - 4 * secondsPerBeat(120))
    expect(loopEntryTime(even, { start: 2, countInBeats: 0 })).toBe(2)
    expect(loopEntryTime(even, { start: 2 })).toBe(2)
  })
})

describe('demoSong', () => {
  it('keeps notes sorted, non-overlapping and inside their phrase', () => {
    const { notes, phrases } = demoSong
    for (let i = 1; i < notes.length; i++) {
      expect(notes[i].start).toBeGreaterThanOrEqual(notes[i - 1].start + notes[i - 1].duration)
    }
    for (const note of notes) {
      const phrase = phrases.find((p) => note.start >= p.start && note.start < p.end)
      expect(phrase, `note at ${note.start}`).toBeDefined()
      expect(note.start + note.duration).toBeLessThanOrEqual(phrase!.end)
    }
    expect(notes.at(-1)!.start).toBeLessThan(demoSong.duration)
  })

  it('finds the note sounding at a time', () => {
    const first = demoSong.notes[0]
    expect(noteAt(demoSong.notes, first.start + 0.01)).toBe(first)
    expect(noteAt(demoSong.notes, 0)).toBeNull()
    expect(songPitchRange(demoSong)).toEqual({ lowMidi: 55, highMidi: 74 })
  })
})

describe('MockTransport', () => {
  function setup() {
    let clock = 0
    const transport = new MockTransport(demoSong, () => clock)
    const advance = (seconds: number) => {
      clock += seconds
      transport.tick()
    }
    return { transport, advance }
  }

  it('advances with rate and pauses', async () => {
    const { transport, advance } = setup()
    await transport.play()
    advance(2)
    expect(transport.now()).toBeCloseTo(2)
    transport.setRate(0.5)
    advance(2)
    expect(transport.now()).toBeCloseTo(3)
    transport.pause()
    advance(5)
    expect(transport.now()).toBeCloseTo(3)
    transport.dispose()
  })

  it('loops a phrase with count-in and stops after the repeat count', async () => {
    const { transport, advance } = setup()
    const phrase = demoSong.phrases[0]
    const countIn = 4 * secondsPerBeat(demoSong.bpm)
    const loops: { iteration: number; done: boolean }[] = []
    transport.on('loop', (payload) => loops.push(payload))
    transport.setLoop({ start: phrase.start, end: phrase.end, countInBeats: 4, repeat: 2 })
    await transport.play()
    expect(transport.now()).toBeCloseTo(phrase.start - countIn)
    expect(transport.isCountIn()).toBe(true)
    advance(countIn + 0.1)
    expect(transport.isCountIn()).toBe(false)
    advance(phrase.end - phrase.start)
    expect(loops).toEqual([{ iteration: 1, done: false }])
    expect(transport.now()).toBeCloseTo(phrase.start - countIn)
    advance(countIn + (phrase.end - phrase.start) + 0.1)
    expect(loops.at(-1)).toEqual({ iteration: 2, done: true })
    expect(transport.state).toBe('paused')
    transport.dispose()
  })

  it('emits end at the end of the song', async () => {
    const { transport, advance } = setup()
    let ended = false
    transport.on('end', () => {
      ended = true
    })
    await transport.play()
    advance(demoSong.duration + 1)
    expect(ended).toBe(true)
    expect(transport.state).toBe('stopped')
    expect(transport.now()).toBe(demoSong.duration)
    transport.dispose()
  })
})

describe('mock voice', () => {
  it('stays near the transposed target once the note has settled', () => {
    const note = demoSong.notes[2]
    const sung = mockSungMidi(note, note.start + note.duration / 2, 2)
    expect(Math.abs(sung - (note.midi + 2))).toBeLessThan(1.5)
  })
})

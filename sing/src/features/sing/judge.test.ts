import { describe, expect, it } from 'vitest'
import type { PitchFrame } from '../../core/contracts'
import { mockSungMidi } from '../../core/mock/mockPitchSource'
import type { Note } from '../../core/types'
import { demoSong } from '../../data/demoSong'
import {
  SungRangeTracker,
  centsError,
  detectVibrato,
  gradeFor,
  highNoteThreshold,
  judgeNote,
  lowerBound,
  noteIndexRange,
  summarize,
  type JudgeOptions,
  type NoteResult,
} from './judge'

const OPTIONS: JudgeOptions = { transpose: 0, ignoreOctave: false }
const STEP = 0.02

/** start~end 구간을 20ms 간격으로 부른 프레임. midiAt이 null을 돌려주면 무음. */
function sing(start: number, end: number, midiAt: (time: number) => number | null): PitchFrame[] {
  const frames: PitchFrame[] = []
  for (let time = start + 0.005; time < end; time += STEP) {
    const midi = midiAt(time)
    frames.push({ time, midi, clarity: midi === null ? 0 : 0.95, rms: midi === null ? 0 : 0.5 })
  }
  return frames
}

const NOTE: Note = { start: 10, duration: 1, midi: 60 }

describe('centsError', () => {
  it('옥타브 무시 옵션이 켜지면 한 옥타브 아래도 맞은 것으로 본다', () => {
    expect(centsError(48.1, 60, false)).toBeCloseTo(-1190)
    expect(centsError(48.1, 60, true)).toBeCloseTo(10)
  })
})

describe('lowerBound', () => {
  it('time 이상인 첫 프레임을 찾는다', () => {
    const frames = sing(0, 1, () => 60)
    const index = lowerBound(frames, 0.5)
    expect(frames[index].time).toBeGreaterThanOrEqual(0.5)
    expect(frames[index - 1].time).toBeLessThan(0.5)
    expect(lowerBound(frames, 99)).toBe(frames.length)
  })
})

describe('gradeFor', () => {
  it('맞은 비율과 평균 오차로 등급을 나눈다', () => {
    expect(gradeFor(0.95, 5)).toBe('perfect')
    expect(gradeFor(0.95, 30)).toBe('great')
    expect(gradeFor(0.8, 0)).toBe('great')
    expect(gradeFor(0.6, 0)).toBe('good')
    expect(gradeFor(0.2, 0)).toBe('bad')
    expect(gradeFor(0, null)).toBe('bad')
  })
})

describe('judgeNote', () => {
  it('정확히 부르면 Perfect이고 바가 전부 채워진다', () => {
    const result = judgeNote(NOTE, sing(10, 11, () => 60.05), OPTIONS)
    expect(result.grade).toBe('perfect')
    expect(result.accuracy).toBeGreaterThan(0.97)
    expect(result.runs).toHaveLength(1)
    expect(result.runs[0]).toMatchObject({ kind: 'hit', start: 10 })
    expect(result.timingOk).toBe(true)
  })

  it('±50 cent를 벗어나면 높았는지 낮았는지 표시한다', () => {
    const high = judgeNote(NOTE, sing(10, 11, () => 60.8), OPTIONS)
    expect(high.grade).toBe('bad')
    expect(high.runs.every((run) => run.kind === 'high')).toBe(true)
    const low = judgeNote(NOTE, sing(10, 11, () => 59.2), OPTIONS)
    expect(low.runs.every((run) => run.kind === 'low')).toBe(true)
    expect(low.meanCents).toBeCloseTo(-80, 0)
  })

  it('절반만 맞으면 Good이고 구간이 나뉜다', () => {
    const result = judgeNote(NOTE, sing(10, 11, (t) => (t < 10.55 ? 60 : 61)), OPTIONS)
    expect(result.accuracy).toBeGreaterThan(0.5)
    expect(result.accuracy).toBeLessThan(0.6)
    expect(result.grade).toBe('good')
    expect(result.runs.map((run) => run.kind)).toEqual(['hit', 'high'])
  })

  it('한 옥타브 낮게 부르면 옵션에 따라 판정이 달라진다', () => {
    const frames = sing(10, 11, () => 48)
    expect(judgeNote(NOTE, frames, OPTIONS).grade).toBe('bad')
    expect(judgeNote(NOTE, frames, { ...OPTIONS, ignoreOctave: true }).grade).toBe('perfect')
  })

  it('키를 바꾸면 기준음이 따라 움직인다', () => {
    const frames = sing(10, 11, () => 58)
    expect(judgeNote(NOTE, frames, OPTIONS).grade).toBe('bad')
    const shifted = judgeNote(NOTE, frames, { ...OPTIONS, transpose: -2 })
    expect(shifted.targetMidi).toBe(58)
    expect(shifted.grade).toBe('perfect')
  })

  it('소리가 없으면 Bad이고 박자도 맞지 않은 것으로 본다', () => {
    const silent = judgeNote(NOTE, sing(10, 11, () => null), OPTIONS)
    expect(silent.grade).toBe('bad')
    expect(silent.voicedRatio).toBe(0)
    expect(silent.timingOk).toBe(false)
    expect(judgeNote(NOTE, [], OPTIONS).grade).toBe('bad')
  })

  it('늦게 시작하면 박자가 어긋난 것으로 본다', () => {
    const result = judgeNote(NOTE, sing(10, 11, (t) => (t < 10.4 ? null : 60)), OPTIONS)
    expect(result.onsetDelay).toBeGreaterThan(0.3)
    expect(result.timingOk).toBe(false)
  })

  it('신뢰도가 낮은 프레임은 무음으로 본다', () => {
    const frames = sing(10, 11, () => 60).map((frame) => ({ ...frame, clarity: 0.2 }))
    expect(judgeNote(NOTE, frames, OPTIONS).voicedRatio).toBe(0)
  })

  it('upTo까지만 보고 부르는 중인 노트를 판정한다', () => {
    const frames = sing(10, 10.5, () => 60)
    const live = judgeNote(NOTE, frames, OPTIONS, 10.5)
    expect(live.accuracy).toBeGreaterThan(0.95)
    expect(live.runs[live.runs.length - 1].end).toBeLessThanOrEqual(10.5)
  })

  it('음 시작을 살짝 끌어올리는 것은 틀린 것으로 세지 않는다', () => {
    const result = judgeNote(NOTE, sing(10, 11, (t) => (t < 10.06 ? 59 : 60)), OPTIONS)
    expect(result.accuracy).toBeGreaterThan(0.97)
    expect(result.runs.every((run) => run.kind === 'hit')).toBe(true)
  })
})

describe('표현 검출', () => {
  it('5.5Hz, ±40 cent 떨림을 비브라토로 검출하고 중심이 맞으면 맞은 것으로 본다', () => {
    const frames = sing(10, 11, (t) => 60 + (t > 10.3 ? Math.sin((t - 10) * 2 * Math.PI * 5.5) * 0.4 : 0))
    const result = judgeNote({ ...NOTE, techniques: ['vibrato'] }, frames, OPTIONS)
    expect(result.vibrato.detected).toBe(true)
    expect(result.vibrato.rateHz).toBeGreaterThan(4.5)
    expect(result.vibrato.rateHz).toBeLessThan(6.5)
    expect(result.vibrato.extentCents).toBeGreaterThan(25)
    expect(result.accuracy).toBeGreaterThan(0.9)
  })

  it('폭이 좁은 떨림(±8 cent)이나 느린 흔들림(2Hz)은 비브라토가 아니다', () => {
    const narrow = sing(10, 11, (t) => 60 + Math.sin(t * 2 * Math.PI * 5.5) * 0.08)
    expect(judgeNote(NOTE, narrow, OPTIONS).vibrato.detected).toBe(false)
    const slow = sing(10, 12, (t) => 60 + Math.sin(t * 2 * Math.PI * 2) * 0.4)
    expect(judgeNote({ ...NOTE, duration: 2 }, slow, OPTIONS).vibrato.detected).toBe(false)
  })

  it('프레임이 너무 적으면 비브라토를 검출하지 않는다', () => {
    expect(detectVibrato([{ time: 0, cents: 0 }]).detected).toBe(false)
  })

  it('아래에서 끌어올리면 올림음, 끝을 떨어뜨리면 내림음이다', () => {
    const up = sing(10, 11, (t) => (t < 10.2 ? 60 - 1.5 * (1 - (t - 10) / 0.2) : 60))
    const upResult = judgeNote({ ...NOTE, techniques: ['bendUp'] }, up, OPTIONS)
    expect(upResult.bendUp).toBe(true)
    expect(upResult.bendDown).toBe(false)
    expect(upResult.accuracy).toBeGreaterThan(0.95)

    const down = sing(10, 11, (t) => (t > 10.8 ? 60 - 1.5 * ((t - 10.8) / 0.2) : 60))
    const downResult = judgeNote({ ...NOTE, techniques: ['bendDown'] }, down, OPTIONS)
    expect(downResult.bendDown).toBe(true)
    expect(downResult.bendUp).toBe(false)
    expect(downResult.accuracy).toBeGreaterThan(0.95)
  })

  it('처음부터 끝까지 낮게 부른 것은 내림음이 아니다', () => {
    expect(judgeNote(NOTE, sing(10, 11, () => 59), OPTIONS).bendDown).toBe(false)
  })

  it('롱톤은 끝까지 소리를 내야 성공이다', () => {
    const long: Note = { start: 10, duration: 1.5, midi: 60, techniques: ['longTone'] }
    expect(judgeNote(long, sing(10, 11.5, () => 60), OPTIONS).longToneHeld).toBe(true)
    expect(judgeNote(long, sing(10, 11.5, (t) => (t < 10.9 ? 60 : null)), OPTIONS).longToneHeld).toBe(false)
  })
})

describe('summarize', () => {
  const notes: Note[] = [
    { start: 0, duration: 1, midi: 60 },
    { start: 1, duration: 1, midi: 72, techniques: ['vibrato', 'longTone'] },
    { start: 2, duration: 1, midi: 62, techniques: ['bendDown'] },
  ]
  const perfect = judgeNote(notes[0], sing(0, 1, () => 60), OPTIONS)
  const vibrato = judgeNote(notes[1], sing(1, 2, (t) => 72 + Math.sin(t * 2 * Math.PI * 5.5) * 0.4), OPTIONS)
  const missed = judgeNote(notes[2], sing(2, 3, () => 63), OPTIONS)
  const threshold = highNoteThreshold(notes)

  it('항목별 점수와 등급 개수를 모은다', () => {
    const summary = summarize(notes, [perfect, vibrato, missed], threshold)
    expect(summary.judged).toBe(3)
    expect(summary.counts.bad).toBe(1)
    expect(summary.techniques.vibrato).toMatchObject({ marked: 1, success: 1, score: 100 })
    expect(summary.techniques.longTone.score).toBe(100)
    expect(summary.techniques.bendDown).toMatchObject({ marked: 1, success: 0, score: 0 })
    expect(summary.techniques.bendUp.score).toBeNull()
    expect(summary.highNote).toBeGreaterThan(90)
    expect(summary.pitchTiming).toBeGreaterThan(60)
    expect(summary.pitchTiming).toBeLessThan(80)
    expect(summary.total).toBeGreaterThan(50)
    expect(summary.total).toBeLessThan(90)
  })

  it('판정되지 않은 노트는 건너뛰고, 범위를 좁힐 수 있다', () => {
    const partial = summarize(notes, [perfect, null, undefined], threshold)
    expect(partial.judged).toBe(1)
    expect(partial.total).toBeGreaterThan(95)
    expect(summarize(notes, [perfect, vibrato, missed], threshold, 2, 3).counts.bad).toBe(1)
    expect(summarize(notes, [], threshold).total).toBe(0)
  })
})

describe('noteIndexRange', () => {
  it('소절 시간 범위에 시작하는 노트의 인덱스 범위를 돌려준다', () => {
    const phrase = demoSong.phrases[1]
    const [from, to] = noteIndexRange(demoSong.notes, phrase.start, phrase.end)
    expect(to - from).toBe(11)
    expect(demoSong.notes[from].lyric).toBe('작')
    expect(demoSong.notes[to].lyric).toBe('떨')
    const last = demoSong.phrases[demoSong.phrases.length - 1]
    expect(noteIndexRange(demoSong.notes, last.start, last.end)[1]).toBe(demoSong.notes.length)
  })
})

describe('SungRangeTracker', () => {
  it('잠깐 튄 음은 버리고 최저·최고음을 구한다', () => {
    const tracker = new SungRangeTracker()
    expect(tracker.range()).toBeNull()
    for (const frame of sing(0, 1, (t) => (t < 0.5 ? 55.2 : 67.4))) tracker.add(frame)
    tracker.add({ time: 2, midi: 90, clarity: 0.9, rms: 0.5 })
    tracker.add({ time: 2.02, midi: 40, clarity: 0.1, rms: 0.5 })
    expect(tracker.range()).toEqual({ lowMidi: 55, highMidi: 67 })
    tracker.reset()
    expect(tracker.range()).toBeNull()
  })
})

describe('목 엔진의 가짜 목소리', () => {
  it('곡 전체를 판정하면 대부분 맞고 일부는 틀리며, 표기된 비브라토·롱톤을 검출한다', () => {
    const results: NoteResult[] = demoSong.notes.map((note) =>
      judgeNote(
        note,
        sing(note.start, note.start + note.duration, (t) => mockSungMidi(note, t, 0)),
        OPTIONS,
      ),
    )
    const summary = summarize(demoSong.notes, results, highNoteThreshold(demoSong.notes))
    expect(summary.judged).toBe(demoSong.notes.length)
    expect(summary.counts.perfect + summary.counts.great).toBeGreaterThan(demoSong.notes.length * 0.6)
    expect(summary.counts.bad).toBeGreaterThan(0)
    expect(summary.techniques.vibrato.marked).toBe(4)
    expect(summary.techniques.vibrato.success).toBeGreaterThanOrEqual(3)
    expect(summary.techniques.longTone.marked).toBe(5)
    expect(summary.total).toBeGreaterThan(60)
    expect(summary.total).toBeLessThan(100)
  })
})

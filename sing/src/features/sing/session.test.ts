import { afterEach, describe, expect, it } from 'vitest'
import type { Engine, PitchFrame, PitchSource } from '../../core/contracts'
import { mockSungMidi } from '../../core/mock/mockPitchSource'
import { MockTransport } from '../../core/mock/mockTransport'
import { noteAt } from '../../core/music'
import { demoSong } from '../../data/demoSong'
import { buildLyricLine, phraseIndexAt } from './lyrics'
import { SingSession } from './session'

const STEP = 0.02

/** 시계를 손으로 움직이는 엔진. detune만큼 전체를 높게(반음) 부른다. */
function createRig() {
  let clock = 0
  let detune = 0
  const transport = new MockTransport(demoSong, () => clock)
  const handlers = new Set<(frame: PitchFrame) => void>()
  const pitch: PitchSource = {
    kind: 'mock',
    start: async () => {},
    stop: () => {},
    subscribe: (handler) => {
      handlers.add(handler)
      return () => {
        handlers.delete(handler)
      }
    },
  }
  const engine: Engine = { transport, pitch, recordingAudio: () => null, dispose: () => transport.dispose() }
  const session = new SingSession(demoSong, engine)
  const advance = (seconds: number) => {
    for (let elapsed = 0; elapsed < seconds; elapsed += STEP) {
      clock += STEP
      transport.tick()
      if (transport.state === 'playing' && !transport.isCountIn()) {
        const time = transport.now()
        const note = noteAt(demoSong.notes, time)
        const frame: PitchFrame = note
          ? { time, midi: mockSungMidi(note, time, transport.transpose) + detune, clarity: 0.95, rms: 0.5 }
          : { time, midi: null, clarity: 0, rms: 0 }
        for (const handler of handlers) handler(frame)
      }
      session.update()
    }
  }
  /** 프레임 없이 시계만 움직인다 */
  const tickOnly = (seconds: number) => {
    clock += seconds
    transport.tick()
    session.update()
  }
  const emit = (frame: PitchFrame) => {
    for (const handler of handlers) handler(frame)
  }
  return { session, transport, advance, tickOnly, emit, setDetune: (value: number) => (detune = value) }
}

let rig: ReturnType<typeof createRig>

afterEach(() => rig?.session.dispose())

describe('SingSession', () => {
  it('곡을 끝까지 부르면 모든 노트가 판정되고 ended가 된다', () => {
    rig = createRig()
    const { session, advance } = rig
    session.play()
    advance(30)
    const mid = session.getSnapshot()
    expect(mid.score).not.toBeNull()
    expect(mid.maxCombo).toBeGreaterThan(3)
    expect(mid.ended).toBe(false)
    advance(31)
    expect(session.getSnapshot().ended).toBe(true)
    expect(session.results.every((result) => result !== null)).toBe(true)
    expect(session.summary().judged).toBe(demoSong.notes.length)
    expect(session.phraseScores().every((score) => score !== null)).toBe(true)
    expect(session.sungPitchRange()).toMatchObject({ lowMidi: expect.any(Number), highMidi: expect.any(Number) })
  })

  it('구간 반복은 회차마다 점수를 기록하고, 다 돌면 멈춘다', () => {
    rig = createRig()
    const { session, transport, advance, setDetune } = rig
    const phrase = demoSong.phrases[2]
    session.startLoop({ start: phrase.start, end: phrase.end, label: '소절 3', countInBeats: 4, repeat: 2 })
    expect(transport.isCountIn()).toBe(true)
    expect(session.getSnapshot().loopRound).toBe(1)

    advance(3 + 6 + 0.1)
    let hud = session.getSnapshot()
    expect(hud.loopRounds).toHaveLength(1)
    expect(hud.loopRound).toBe(2)
    expect(hud.loopDone).toBe(false)
    expect(session.ghostFrames.length).toBeGreaterThan(100)
    expect(transport.isCountIn()).toBe(true)

    // 2회차는 전부 높게 불러 점수가 떨어져야 한다
    setDetune(1)
    advance(3 + 6 + 0.1)
    hud = session.getSnapshot()
    expect(hud.loopRounds).toHaveLength(2)
    expect(hud.loopDone).toBe(true)
    expect(hud.transportState).toBe('paused')
    expect(hud.loopRounds[1].score).toBeLessThan(hud.loopRounds[0].score)
    // 구간 밖의 노트는 판정하지 않는다
    expect(session.results.filter((result) => result !== null)).toHaveLength(10)
  })

  it('다음 회차의 프레임이 loop 이벤트보다 먼저 와도 끝 노트를 제대로 판정한다', () => {
    // 구간 끝에서 끝나는 노트: 이음새 전에는 판정되지 않고 loop 이벤트에서 판정된다
    const phrase = demoSong.phrases[2]
    const lastIndex = demoSong.notes.findIndex((note) => note.start >= phrase.start) + 3
    const lastNote = demoSong.notes[lastIndex]
    const selection = {
      start: phrase.start,
      end: lastNote.start + lastNote.duration,
      label: '구간',
      countInBeats: 0,
      repeat: 3,
    }
    const firstNote = noteAt(demoSong.notes, phrase.start + 0.005)!
    const earlyFrame: PitchFrame = {
      time: phrase.start + 0.005,
      midi: mockSungMidi(firstNote, phrase.start + 0.005, 0),
      clarity: 0.95,
      rms: 0.5,
    }
    const run = (early: boolean) => {
      rig = createRig()
      const { session, transport, advance, tickOnly, emit } = rig
      session.startLoop(selection)
      while (transport.now() < selection.end - STEP) advance(STEP)
      if (early) emit(earlyFrame)
      tickOnly(2 * STEP)
      const outcome = {
        rounds: session.getSnapshot().loopRounds,
        grade: session.results[lastIndex]?.grade,
        ghost: session.ghostFrames.length,
        frames: session.frames.filter((frame) => frame.time >= selection.start).length,
      }
      session.dispose()
      return outcome
    }
    const inOrder = run(false)
    const reversed = run(true)
    expect(inOrder.rounds).toHaveLength(1)
    expect(inOrder.grade).not.toBe('bad')
    expect(reversed.rounds).toHaveLength(1)
    expect(reversed.grade).toBe(inOrder.grade)
    expect(reversed.rounds[0].score).toBeCloseTo(inOrder.rounds[0].score)
    expect(reversed.ghost).toBe(inOrder.ghost)
    // 먼저 온 다음 회차의 프레임은 지워지지 않는다
    expect(reversed.frames).toBe(1)
  })

  it('반복을 풀면 그 자리에서 이어 부른다', () => {
    rig = createRig()
    const { session, transport, advance } = rig
    const phrase = demoSong.phrases[6]
    session.startLoop({ start: phrase.start, end: phrase.end, label: '소절 7', countInBeats: 0, repeat: 1 })
    advance(6.1)
    expect(session.getSnapshot().loopDone).toBe(true)
    session.clearLoop()
    expect(session.getSnapshot().loop).toBeNull()
    expect(transport.getLoop()).toBeNull()
    expect(transport.state).toBe('playing')
    expect(transport.now()).toBeCloseTo(phrase.end, 1)
    advance(13)
    expect(session.getSnapshot().ended).toBe(true)
    // 소절 7, 8만 불렀다
    expect(session.phraseScores().map((score) => score !== null)).toEqual([
      false, false, false, false, false, false, true, true,
    ])
  })

  it('처음부터를 누르면 기록이 지워진다', () => {
    rig = createRig()
    const { session, transport, advance } = rig
    session.play()
    advance(15)
    expect(session.summary().judged).toBeGreaterThan(0)
    session.restart()
    expect(transport.now()).toBe(0)
    expect(session.summary().judged).toBe(0)
    expect(session.frames).toHaveLength(0)
    expect(session.getSnapshot()).toMatchObject({ score: null, combo: 0, maxCombo: 0 })
  })

  it('키와 옥타브 무시 설정이 판정 옵션에 반영된다', () => {
    rig = createRig()
    const { session } = rig
    session.setTranspose(-9)
    session.setIgnoreOctave(true)
    expect(session.judgeOptions()).toEqual({ transpose: -6, ignoreOctave: true })
    expect(session.getSnapshot()).toMatchObject({ transpose: -6, ignoreOctave: true })
  })
})

describe('가사 줄', () => {
  it('음절을 소절 문장의 띄어쓰기에 맞춰 늘어놓는다', () => {
    const phrase = demoSong.phrases[0]
    const tokens = buildLyricLine(phrase, demoSong.notes)
    expect(tokens.map((token) => token.text).join('')).toBe(phrase.text)
    const syllables = tokens.filter((token) => token.noteIndex !== null)
    expect(syllables).toHaveLength(11)
    expect(syllables[0].start).toBe(phrase.start)
    // 음절 구간은 다음 음절 시작까지 이어진다
    expect(syllables[0].end).toBe(syllables[1].start)
    expect(syllables[0].register).toBe('chest')
  })

  it('문장과 음절이 맞지 않으면 음절만 이어 붙인다', () => {
    const phrase = { ...demoSong.phrases[0], text: '전혀 다른 문장' }
    const tokens = buildLyricLine(phrase, demoSong.notes)
    expect(tokens.every((token) => token.noteIndex !== null)).toBe(true)
    expect(tokens).toHaveLength(11)
  })

  it('가사 없는 노트는 앞 음절에 붙는다', () => {
    const notes = [
      { start: 0, duration: 0.5, midi: 60, lyric: '아' },
      { start: 0.5, duration: 0.5, midi: 62 },
      { start: 1, duration: 0.5, midi: 64, lyric: '오' },
    ]
    const tokens = buildLyricLine({ id: 'p', start: 0, end: 2, text: '아 오' }, notes)
    expect(tokens.map((token) => token.text)).toEqual(['아', ' ', '오'])
    expect(tokens[0].end).toBe(1)
  })

  it('소절 중간의 숨은 숨 바로 앞에 부른 음절에 표시하고, 소절 밖의 숨은 무시한다', () => {
    const notes = [
      { start: 0, duration: 0.4, midi: 60, lyric: '아' },
      { start: 0.4, duration: 0.4, midi: 62 },
      { start: 1, duration: 0.5, midi: 64, lyric: '오' },
      { start: 1.5, duration: 0.5, midi: 65, lyric: '우' },
    ]
    const phrase = { id: 'p', start: 0, end: 2.2, text: '아 오우' }
    // 0.8초: '아'를 끝까지 끈 뒤 쉬는 숨, 2.2초는 소절 끝, 3초는 소절 밖
    const tokens = buildLyricLine(phrase, notes, [0.8, 2.2, 3])
    const marked = tokens.filter((token) => token.breathAfter).map((token) => token.text)
    expect(marked).toEqual(['아'])
    expect(buildLyricLine(phrase, notes).some((token) => token.breathAfter)).toBe(false)
  })

  it('아직 끝나지 않은 첫 소절을 고른다', () => {
    expect(phraseIndexAt(demoSong.phrases, 0)).toBe(0)
    expect(phraseIndexAt(demoSong.phrases, demoSong.phrases[0].end)).toBe(1)
    expect(phraseIndexAt(demoSong.phrases, 59)).toBe(demoSong.phrases.length)
  })
})

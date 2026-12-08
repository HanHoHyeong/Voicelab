import { describe, expect, it } from 'vitest'
import type { TransportState } from '../core/contracts'
import { secondsPerBeat } from '../core/music'
import { demoSong } from '../data/demoSong'
import { SongTransport, type ScheduleContext, type TransportOutput } from './songTransport'
import type { PlanWindow } from './timeline'

/** 소리를 내지 않고 예약 내용만 기록하는 출력. 시계는 테스트가 직접 움직인다. */
class FakeOutput implements TransportOutput {
  time = 0
  outputLatency: number
  startDelay: number
  lookahead: number
  windows: (PlanWindow & { countIn: ScheduleContext['countIn']; transpose: number })[] = []
  runs = 0
  ended = 0
  rateChanges: { rate: number; at: number }[] = []
  prepareGate: Promise<void> = Promise.resolve()

  constructor({ latency = 0, startDelay = 0, lookahead = 0 } = {}) {
    this.outputLatency = latency
    this.startDelay = startDelay
    this.lookahead = lookahead
  }

  prepare(): Promise<void> {
    return this.prepareGate
  }
  scheduleTime(): number {
    return this.time
  }
  heardTime(): number {
    return this.time - this.outputLatency
  }
  latency(): number {
    return this.outputLatency
  }
  beginRun(): void {
    this.runs += 1
  }
  schedule(window: PlanWindow, context: ScheduleContext): void {
    this.windows.push({ ...window, countIn: context.countIn, transpose: context.transpose })
  }
  setRate(rate: number, at: number): void {
    this.rateChanges.push({ rate, at })
  }
  setTranspose(): void {}
  endRun(): void {
    this.ended += 1
  }
  setVolume(): void {}
  onInterrupt(): void {}
  dispose(): void {}
}

function setup(options?: { latency?: number; startDelay?: number; lookahead?: number }) {
  const output = new FakeOutput(options)
  const transport = new SongTransport(demoSong, output)
  const advance = (seconds: number) => {
    output.time += seconds
    transport.tick()
  }
  return { transport, output, advance }
}

const phrase = demoSong.phrases[0]
const countIn = 4 * secondsPerBeat(demoSong.bpm)

describe('SongTransport: 목 Transport와 같은 의미', () => {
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
    expect(transport.state).toBe('paused')
    transport.dispose()
  })

  it('loops a phrase with count-in and stops after the repeat count', async () => {
    const { transport, advance } = setup()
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
    expect(transport.now()).toBeCloseTo(phrase.start - countIn + 0.1)
    expect(transport.isCountIn()).toBe(true)
    advance(countIn + (phrase.end - phrase.start) + 0.1)
    expect(loops.at(-1)).toEqual({ iteration: 2, done: true })
    expect(transport.state).toBe('paused')
    expect(transport.now()).toBe(phrase.end)
    transport.dispose()
  })

  it('emits end at the end of the song, then stops', async () => {
    const { transport, advance } = setup()
    const events: string[] = []
    transport.on('state', (state) => events.push(state))
    transport.on('end', () => events.push('end'))
    await transport.play()
    advance(demoSong.duration + 1)
    expect(events).toEqual(['playing', 'stopped', 'end'])
    expect(transport.now()).toBe(demoSong.duration)
    // 끝난 뒤 다시 재생하면 처음부터
    await transport.play()
    expect(transport.now()).toBe(0)
    transport.dispose()
  })

  it('stop() returns to the start, or to the loop entry when looping', async () => {
    const { transport, advance } = setup()
    await transport.play()
    advance(5)
    transport.stop()
    expect(transport.state).toBe('stopped')
    expect(transport.now()).toBe(0)
    transport.setLoop({ start: phrase.start, end: phrase.end, countInBeats: 4 })
    await transport.play()
    advance(countIn + 1)
    transport.stop()
    expect(transport.now()).toBeCloseTo(phrase.start - countIn)
    transport.dispose()
  })

  it('restarts the loop from its entry when play() is called after the last repeat', async () => {
    const { transport, advance } = setup()
    const loops: number[] = []
    transport.on('loop', ({ iteration }) => loops.push(iteration))
    transport.setLoop({ start: phrase.start, end: phrase.end, countInBeats: 0, repeat: 1 })
    await transport.play()
    advance(phrase.end - phrase.start + 0.1)
    expect(transport.state).toBe('paused')
    await transport.play()
    expect(transport.now()).toBe(phrase.start)
    advance(phrase.end - phrase.start + 0.1)
    expect(loops).toEqual([1, 1])
    transport.dispose()
  })
})

describe('SongTransport: 예약과 지연', () => {
  it('reports the heard position, which lags the scheduled audio by the output latency', async () => {
    const { transport, advance } = setup({ latency: 0.1, startDelay: 0.05, lookahead: 0.2 })
    await transport.play()
    // 첫 소리는 startDelay 뒤에 나가고, 그 소리가 들리는 것은 출력 지연만큼 더 뒤다
    expect(transport.now()).toBe(0)
    advance(0.1)
    expect(transport.now()).toBe(0)
    advance(0.05)
    expect(transport.now()).toBeCloseTo(0)
    advance(1)
    expect(transport.now()).toBeCloseTo(1)
    transport.dispose()
  })

  it('schedules ahead by the lookahead and hands the output contiguous windows', async () => {
    const { transport, output, advance } = setup({ lookahead: 0.2 })
    await transport.play()
    expect(output.windows.at(-1)!.songTo).toBeCloseTo(0.2)
    advance(0.5)
    advance(0.5)
    expect(output.windows.at(-1)!.songTo).toBeCloseTo(1.2)
    for (let i = 1; i < output.windows.length; i++) {
      expect(output.windows[i].songFrom).toBe(output.windows[i - 1].songTo)
    }
    expect(output.windows.filter((window) => window.entry)).toHaveLength(1)
    transport.dispose()
  })

  it('fires the loop event when the boundary is heard, not when it is scheduled', async () => {
    const { transport, output, advance } = setup({ latency: 0.1, lookahead: 0.3 })
    const loops: number[] = []
    transport.on('loop', ({ iteration }) => loops.push(iteration))
    transport.setLoop({ start: phrase.start, end: phrase.end, countInBeats: 0 })
    await transport.play()
    advance(phrase.end - phrase.start - 0.2)
    // 경계 너머까지 이미 예약됐다
    expect(output.windows.some((window) => window.boundary)).toBe(true)
    expect(output.windows.at(-1)).toMatchObject({ entry: true, songFrom: phrase.start })
    expect(loops).toEqual([])
    advance(0.25)
    expect(loops).toEqual([])
    expect(transport.now()).toBeCloseTo(phrase.end - 0.05)
    advance(0.1)
    expect(loops).toEqual([1])
    expect(transport.now()).toBeCloseTo(phrase.start + 0.05)
    transport.dispose()
  })

  it('changes rate at the scheduling horizon without moving the position', async () => {
    const { transport, output, advance } = setup({ lookahead: 0.2 })
    await transport.play()
    advance(1)
    const before = transport.now()
    transport.setRate(0.5)
    expect(transport.rate).toBe(0.5)
    expect(transport.now()).toBe(before)
    expect(output.rateChanges.at(-1)).toEqual({ rate: 0.5, at: expect.closeTo(1.2) })
    advance(0.2)
    expect(transport.now()).toBeCloseTo(1.2)
    advance(1)
    expect(transport.now()).toBeCloseTo(1.7)
    transport.dispose()
  })

  it('clamps rate to 0.5~1.5', () => {
    const { transport } = setup()
    transport.setRate(3)
    expect(transport.rate).toBe(1.5)
    transport.setRate(0.1)
    expect(transport.rate).toBe(0.5)
  })

  it('marks the count-in range for the output and passes the transpose', async () => {
    const { transport, output } = setup({ lookahead: 0.2 })
    transport.setTranspose(-2)
    transport.setLoop({ start: phrase.start, end: phrase.end, countInBeats: 4 })
    await transport.play()
    const [first] = output.windows
    expect(first.transpose).toBe(-2)
    expect(first.songFrom).toBeCloseTo(phrase.start - countIn)
    expect(first.countIn?.from).toBe(first.songFrom)
    expect(first.countIn?.to).toBe(phrase.start)
    const beat = secondsPerBeat(demoSong.bpm)
    expect(first.countIn?.times).toHaveLength(4)
    first.countIn?.times.forEach((time, k) => expect(time).toBeCloseTo(phrase.start - (4 - k) * beat))
    transport.dispose()
  })

  it('keeps playing seamlessly when a loop is set around the current position', async () => {
    const { transport, output, advance } = setup({ lookahead: 0.2 })
    transport.seek(phrase.start + 1)
    await transport.play()
    advance(0.5)
    transport.setLoop({ start: phrase.start, end: phrase.end, countInBeats: 4 })
    expect(output.runs).toBe(1)
    expect(transport.now()).toBeCloseTo(phrase.start + 1.5)
    // 구간 밖에서 걸면 카운트인부터 다시 시작한다
    const other = demoSong.phrases[3]
    transport.setLoop({ start: other.start, end: other.end, countInBeats: 4 })
    expect(output.runs).toBe(2)
    expect(transport.now()).toBeCloseTo(other.start - countIn)
    expect(transport.isCountIn()).toBe(true)
    transport.dispose()
  })

  it('seeks while playing by restarting the run at the new position', async () => {
    const { transport, output, advance } = setup({ lookahead: 0.2 })
    await transport.play()
    advance(1)
    transport.seek(20)
    expect(output.runs).toBe(2)
    expect(transport.now()).toBe(20)
    expect(output.windows.at(-1)).toMatchObject({ entry: true, songFrom: 20 })
    advance(1)
    expect(transport.now()).toBeCloseTo(21)
    transport.dispose()
  })

  it('does not start if pause() arrives while play() is still preparing', async () => {
    const { transport, output } = setup()
    let release = () => {}
    output.prepareGate = new Promise((resolve) => {
      release = resolve
    })
    const states: TransportState[] = []
    transport.on('state', (state) => states.push(state))
    const pending = transport.play()
    transport.pause()
    release()
    await pending
    expect(states).toEqual([])
    expect(transport.state).toBe('stopped')
    // 그 뒤의 play()는 정상 동작한다
    await transport.play()
    expect(transport.state).toBe('playing')
    transport.dispose()
  })

  it('can be played again after dispose()', async () => {
    const { transport, advance } = setup()
    await transport.play()
    advance(1)
    transport.dispose()
    expect(transport.state).toBe('stopped')
    await transport.play()
    advance(1)
    expect(transport.now()).toBeCloseTo(2)
    transport.dispose()
  })

  it('maps an audio time to the song time that was audible then', async () => {
    const { transport, advance } = setup({ latency: 0.1 })
    await transport.play()
    advance(2)
    expect(transport.timeAtAudioTime(2)).toBeCloseTo(1.9)
    expect(transport.timeAtAudioTime(1.5)).toBeCloseTo(1.4)
    transport.pause()
    expect(transport.timeAtAudioTime(1.5)).toBeCloseTo(1.9)
  })
})

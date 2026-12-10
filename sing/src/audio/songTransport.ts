import type { LoopRange, Transport, TransportEvents, TransportState } from '../core/contracts'
import { countInTimes, loopEntryTime } from '../core/music'
import type { Song } from '../core/types'
import { Timeline, type Boundary, type PlanWindow } from './timeline'

/**
 * Transport의 재생 논리(상태, 위치, 반복, 이벤트). 소리를 실제로 내는 일은 TransportOutput에 맡긴다.
 * 동작 의미는 core/mock/mockTransport.ts를 따른다.
 *
 * 시간 모델: 소리는 output.scheduleTime() 기준으로 lookahead만큼 미리 예약하고,
 * now()는 output.heardTime()(출력 지연을 뺀 시각)의 곡 시간을 돌려준다.
 * 그래서 재생 직후와 반복 경계에서는 "예약은 됐지만 아직 들리지 않은" 짧은 구간이 있고,
 * loop·end 이벤트는 그 경계가 실제로 들리는 순간에 나간다.
 */

export interface ScheduleContext {
  /** 키 변경량(반음) */
  transpose: number
  /**
   * 카운트인 구간 [from, to)(곡 시간)과 클릭을 칠 시각들(오름차순, 첫 박이 from).
   * 반복이 없거나 카운트인이 0박이면 null.
   */
  countIn: { from: number; to: number; times: number[] } | null
}

/** 소리를 내는 쪽. 실제 구현은 WebAudioOutput, 테스트에서는 가짜를 쓴다. */
export interface TransportOutput {
  /** 재생을 시작한 뒤 첫 소리가 나갈 때까지 두는 여유(초) */
  readonly startDelay: number
  /** 얼마나 앞까지 미리 예약할지(초) */
  readonly lookahead: number
  /** 재생 준비(AudioContext 시작, 음원 로딩). 사용자 제스처 뒤에 불린다. */
  prepare(): Promise<void>
  /** 예약 기준 시각(AudioContext.currentTime) */
  scheduleTime(): number
  /** 지금 귀에 들리는 소리가 예약됐던 시각(scheduleTime - 출력 지연) */
  heardTime(): number
  /** 출력 지연(초) */
  latency(): number
  beginRun(rate: number, transpose: number): void
  /** 창 하나만큼의 소리를 예약한다. */
  schedule(window: PlanWindow, context: ScheduleContext): void
  /** at 시각부터 속도·키를 바꾼다(이미 울리고 있는 소리에도 적용). */
  setRate(rate: number, at: number): void
  setTranspose(semitones: number, at: number): void
  /** 예약한 소리와 울리는 소리를 모두 끊는다. */
  endRun(): void
  setVolume(target: 'backing' | 'guide', volume: number): void
  /** 장치 문제 등으로 출력이 멈췄을 때 불릴 콜백을 등록한다. */
  onInterrupt(handler: (() => void) | null): void
  dispose(): void
}

type Handlers = { [K in keyof TransportEvents]: Set<(payload: TransportEvents[K]) => void> }

const TICK_MS = 25
export const MIN_RATE = 0.5
export const MAX_RATE = 1.5
/** 이보다 짧은 반복 구간은 받지 않는다(초) */
const MIN_LOOP_LENGTH = 0.05

function emptyHandlers(): Handlers {
  return { state: new Set(), loop: new Set(), end: new Set() }
}

export class SongTransport implements Transport {
  readonly duration: number
  /** 카운트인을 박 격자에 맞추는 데 쓴다 */
  private readonly song: Song
  private readonly output: TransportOutput
  private readonly timeline: Timeline
  private handlers: Handlers = emptyHandlers()
  private _state: TransportState = 'stopped'
  private _rate = 1
  private _transpose = 0
  private loop: LoopRange | null = null
  /** 들린 기준으로 끝난 회차 수 */
  private iteration = 0
  /** 재생 중이 아닐 때의 위치(곡 시간) */
  private position = 0
  private timer: ReturnType<typeof setInterval> | null = null
  /** play()가 준비를 기다리는 동안 pause/stop/seek가 끼어들었는지 가리는 번호 */
  private generation = 0
  private starting: Promise<void> | null = null
  private startingGeneration = -1

  constructor(song: Song, output: TransportOutput) {
    this.duration = song.duration
    this.song = song
    this.output = output
    this.timeline = new Timeline(song.duration, (loop) => loopEntryTime(song, loop))
    this.output.onInterrupt(() => this.pause())
  }

  get state(): TransportState {
    return this._state
  }

  get rate(): number {
    return this._rate
  }

  get transpose(): number {
    return this._transpose
  }

  now(): number {
    if (this._state !== 'playing' || !this.timeline.active) return this.position
    return this.timeline.positionAt(this.output.heardTime())
  }

  /**
   * 오디오 시각 audioTime(AudioContext.currentTime 기준)에 귀에 들리고 있던 곡 시간.
   * 마이크 프레임처럼 조금 전에 일어난 일의 곡 시간을 구할 때 쓴다.
   */
  timeAtAudioTime(audioTime: number): number {
    if (this._state !== 'playing' || !this.timeline.active) return this.position
    return this.timeline.positionAt(audioTime - this.output.latency())
  }

  isCountIn(): boolean {
    if (!this.loop) return false
    const position = this.now()
    return position < this.loop.start && position >= this.loopEntry() - 1e-9
  }

  play(): Promise<void> {
    if (this._state === 'playing') return Promise.resolve()
    if (this.starting && this.startingGeneration === this.generation) return this.starting
    const generation = ++this.generation
    this.startingGeneration = generation
    const starting = this.output
      .prepare()
      .then(() => {
        if (generation !== this.generation || this._state === 'playing') return
        if (!this.loop && this.position >= this.duration) this.position = 0
        if (this.loop && (this.position >= this.loop.end || this.position < this.loopEntry())) {
          this.position = this.loopEntry()
          this.iteration = 0
        }
        this.startRun()
        this.setState('playing')
        this.timer ??= setInterval(() => this.tick(), TICK_MS)
        this.tick()
      })
      .finally(() => {
        if (this.starting === starting) this.starting = null
      })
    this.starting = starting
    return starting
  }

  pause(): void {
    this.cancelPendingPlay()
    if (this._state !== 'playing') return
    this.position = this.now()
    this.endRun()
    this.setState('paused')
  }

  stop(): void {
    this.cancelPendingPlay()
    this.endRun()
    this.position = this.loop ? this.loopEntry() : 0
    this.iteration = 0
    this.setState('stopped')
  }

  seek(time: number): void {
    const target = Math.max(0, Math.min(Number.isFinite(time) ? time : 0, this.duration))
    if (this._state !== 'playing') {
      this.position = target
      return
    }
    this.position = this.loop && target >= this.loop.end ? this.loopEntry() : target
    this.restartRun()
  }

  setLoop(loop: LoopRange | null): void {
    const next = this.validLoop(loop)
    const position = this.now()
    this.loop = next
    this.iteration = 0
    const seamless = this.timeline.setLoop(next)
    const outside = next !== null && (position < next.start || position >= next.end)
    if (this._state !== 'playing') {
      if (outside) this.position = this.loopEntry()
      return
    }
    if (outside) {
      this.position = this.loopEntry()
      this.restartRun()
    } else if (!seamless) {
      this.position = position
      this.restartRun()
    }
  }

  getLoop(): LoopRange | null {
    return this.loop
  }

  setRate(rate: number): void {
    if (!Number.isFinite(rate)) return
    const next = Math.max(MIN_RATE, Math.min(rate, MAX_RATE))
    this._rate = next
    this.timeline.setRate(next)
    this.output.setRate(next, this.timeline.active ? this.timeline.horizon : 0)
  }

  setTranspose(semitones: number): void {
    if (!Number.isFinite(semitones)) return
    this._transpose = semitones
    this.output.setTranspose(semitones, this.timeline.active ? this.timeline.horizon : 0)
  }

  setVolume(target: 'backing' | 'guide', volume: number): void {
    this.output.setVolume(target, Math.max(0, Math.min(Number.isFinite(volume) ? volume : 0, 1)))
  }

  on<K extends keyof TransportEvents>(event: K, handler: (payload: TransportEvents[K]) => void): () => void {
    this.handlers[event].add(handler)
    return () => {
      this.handlers[event].delete(handler)
    }
  }

  /**
   * 자원을 놓는다. 목 Transport와 마찬가지로, 그 뒤에 다시 play()를 부르면 새로 준비해서 재생한다
   * (React StrictMode가 effect를 두 번 돌릴 때 같은 엔진이 재사용된다).
   */
  dispose(): void {
    this.cancelPendingPlay()
    if (this._state === 'playing') this.position = this.now()
    this.endRun()
    this._state = 'stopped'
    this.handlers = emptyHandlers()
    this.output.dispose()
  }

  /** 예약을 앞으로 채우고, 들리는 위치가 지나간 경계를 처리한다. 재생 중에는 타이머가 부른다. */
  tick(): void {
    if (this._state !== 'playing' || !this.timeline.active) return
    const context = this.scheduleContext()
    for (const window of this.timeline.plan(this.output.scheduleTime() + this.output.lookahead)) {
      this.output.schedule(window, context)
    }
    for (const boundary of this.timeline.advanceHeard(this.output.heardTime())) {
      this.handleBoundary(boundary)
      if (this._state !== 'playing') return
    }
  }

  private handleBoundary(boundary: Boundary): void {
    if (boundary.kind === 'end') {
      this.position = this.duration
      this.endRun()
      this.setState('stopped')
      this.emit('end', undefined)
      return
    }
    this.iteration = boundary.iteration
    if (boundary.done) {
      this.position = this.loop ? this.loop.end : this.position
      this.endRun()
      this.setState('paused')
    }
    this.emit('loop', { iteration: boundary.iteration, done: boundary.done })
  }

  private scheduleContext(): ScheduleContext {
    const times = this.loop ? countInTimes(this.song, this.loop.start, this.loop.countInBeats ?? 0) : []
    return {
      transpose: this._transpose,
      countIn: this.loop && times.length > 0 ? { from: times[0], to: this.loop.start, times } : null,
    }
  }

  /** 반복 한 회차가 시작되는 곡 시간(카운트인 포함) */
  private loopEntry(): number {
    return this.loop ? loopEntryTime(this.song, this.loop) : 0
  }

  private validLoop(loop: LoopRange | null): LoopRange | null {
    if (!loop) return null
    if (!Number.isFinite(loop.start) || !Number.isFinite(loop.end)) return null
    if (loop.end - loop.start < MIN_LOOP_LENGTH) return null
    return loop
  }

  private startRun(): void {
    this.output.beginRun(this._rate, this._transpose)
    this.timeline.begin(this.output.scheduleTime() + this.output.startDelay, this.position, this.iteration)
  }

  /** 재생 중에 위치가 바뀌었을 때: 예약한 소리를 버리고 this.position에서 다시 시작한다. */
  private restartRun(): void {
    this.output.endRun()
    this.startRun()
    this.tick()
  }

  private endRun(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.timeline.active) {
      this.timeline.clear()
      this.output.endRun()
    }
  }

  private cancelPendingPlay(): void {
    this.generation += 1
  }

  private setState(state: TransportState): void {
    if (this._state === state) return
    this._state = state
    this.emit('state', state)
  }

  private emit<K extends keyof TransportEvents>(event: K, payload: TransportEvents[K]): void {
    for (const handler of [...this.handlers[event]]) handler(payload)
  }
}

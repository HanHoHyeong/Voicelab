import type { LoopRange, Transport, TransportEvents, TransportState } from '../contracts'
import { loopEntryTime, type BeatGrid } from '../music'
import type { Song } from '../types'

type Handlers = { [K in keyof TransportEvents]: Set<(payload: TransportEvents[K]) => void> }

const TICK_MS = 20

/**
 * 소리 없이 시간만 흐르는 Transport. 화면 개발과 자동 검증용.
 * clock을 주입하면 테스트에서 시간을 직접 움직일 수 있다(tick()을 손으로 호출).
 */
export class MockTransport implements Transport {
  readonly duration: number
  /** 카운트인을 박 격자에 맞추는 데 쓴다 */
  private readonly grid: BeatGrid
  private readonly clock: () => number
  private handlers: Handlers = { state: new Set(), loop: new Set(), end: new Set() }
  private _state: TransportState = 'stopped'
  private _rate = 1
  private _transpose = 0
  private loop: LoopRange | null = null
  private iteration = 0
  /** 기준점: anchorReal(실제 시각, 초)일 때 곡 시간이 anchorSong이었다 */
  private anchorSong = 0
  private anchorReal = 0
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(song: Song, clock: () => number = () => performance.now() / 1000) {
    this.duration = song.duration
    this.grid = song
    this.clock = clock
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
    const raw =
      this._state === 'playing' ? this.anchorSong + (this.clock() - this.anchorReal) * this._rate : this.anchorSong
    return Math.min(raw, this.loop ? this.loop.end : this.duration)
  }

  isCountIn(): boolean {
    return this.loop !== null && this.now() < this.loop.start && this.now() >= this.loopEntry() - 1e-9
  }

  async play(): Promise<void> {
    if (this._state === 'playing') return
    if (!this.loop && this.anchorSong >= this.duration) this.anchorSong = 0
    if (this.loop && (this.anchorSong >= this.loop.end || this.anchorSong < this.loopEntry())) {
      this.anchorSong = this.loopEntry()
      this.iteration = 0
    }
    this.anchorReal = this.clock()
    this.setState('playing')
    this.timer ??= setInterval(() => this.tick(), TICK_MS)
  }

  pause(): void {
    if (this._state !== 'playing') return
    this.anchorSong = this.now()
    this.clearTimer()
    this.setState('paused')
  }

  stop(): void {
    this.clearTimer()
    this.anchorSong = this.loop ? this.loopEntry() : 0
    this.iteration = 0
    this.setState('stopped')
  }

  seek(time: number): void {
    this.anchorSong = Math.max(0, Math.min(time, this.duration))
    this.anchorReal = this.clock()
  }

  setLoop(loop: LoopRange | null): void {
    this.loop = loop
    this.iteration = 0
    if (!loop) return
    const position = this.now()
    if (position < loop.start || position >= loop.end) {
      this.anchorSong = this.loopEntry()
      this.anchorReal = this.clock()
    }
  }

  getLoop(): LoopRange | null {
    return this.loop
  }

  setRate(rate: number): void {
    this.anchorSong = this.now()
    this.anchorReal = this.clock()
    this._rate = rate
  }

  setTranspose(semitones: number): void {
    this._transpose = semitones
  }

  setVolume(): void {
    // 소리를 내지 않으므로 할 일이 없다
  }

  on<K extends keyof TransportEvents>(event: K, handler: (payload: TransportEvents[K]) => void): () => void {
    this.handlers[event].add(handler)
    return () => {
      this.handlers[event].delete(handler)
    }
  }

  dispose(): void {
    this.clearTimer()
    this.handlers = { state: new Set(), loop: new Set(), end: new Set() }
  }

  /** 구간 끝/곡 끝 도달을 처리한다. 재생 중에는 타이머가 호출한다. */
  tick(): void {
    if (this._state !== 'playing') return
    const position = this.now()
    if (this.loop) {
      if (position < this.loop.end) return
      this.iteration += 1
      const done = this.loop.repeat != null && this.iteration >= this.loop.repeat
      if (done) {
        this.anchorSong = this.loop.end
        this.clearTimer()
        this.setState('paused')
      } else {
        this.anchorSong = this.loopEntry()
        this.anchorReal = this.clock()
      }
      this.emit('loop', { iteration: this.iteration, done })
      return
    }
    if (position >= this.duration) {
      this.anchorSong = this.duration
      this.clearTimer()
      this.setState('stopped')
      this.emit('end', undefined)
    }
  }

  /** 반복 한 회차가 시작되는 곡 시간(카운트인 포함) */
  private loopEntry(): number {
    return this.loop ? loopEntryTime(this.grid, this.loop) : 0
  }

  private setState(state: TransportState): void {
    if (this._state === state) return
    this._state = state
    this.emit('state', state)
  }

  private emit<K extends keyof TransportEvents>(event: K, payload: TransportEvents[K]): void {
    for (const handler of this.handlers[event]) handler(payload)
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}

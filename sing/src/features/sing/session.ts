/**
 * 노래 한 판의 상태. 엔진(Transport, PitchSource)을 구독해 프레임을 모으고 노트가 끝날 때마다 판정한다.
 * React 밖에 두어, 캔버스는 매 프레임 이 객체를 직접 읽고 React는 노트 단위로 바뀌는 HudState만 구독한다.
 */
import type { Engine, PitchFrame, TransportState } from '../../core/contracts'
import { loopEntryTime } from '../../core/music'
import type { Song } from '../../core/types'
import {
  SungRangeTracker,
  highNoteThreshold,
  judgeNote,
  lowerBound,
  noteIndexRange,
  summarize,
  type Grade,
  type JudgeOptions,
  type NoteResult,
  type ScoreSummary,
} from './judge'

/** 노트가 끝난 뒤 판정까지 기다리는 시간(초). 늦게 도착하는 프레임을 받기 위해서다. */
const FINALIZE_DELAY = 0.06
export const TRANSPOSE_MIN = -6
export const TRANSPOSE_MAX = 6

export interface LoopSelection {
  /** 반복 구간(곡 시간, 초) */
  start: number
  end: number
  /** 화면에 보여 줄 이름(예: "소절 3", "후렴") */
  label: string
  countInBeats: number
  /** null이면 무한 반복 */
  repeat: number | null
}

export interface LoopRound {
  /** 1부터 */
  round: number
  score: number
}

/** 방금 내려진 판정. 캔버스와 HUD의 판정 연출이 이 값을 본다. */
export interface JudgePop {
  seq: number
  noteIndex: number
  grade: Grade
  combo: number
  /** 판정이 내려진 실제 시각(performance.now(), ms) */
  at: number
}

export interface HudState {
  transportState: TransportState
  /** 실시간 점수 0~100. 아직 판정된 노트가 없으면 null. 구간 반복 중에는 이번 회차 점수. */
  score: number | null
  combo: number
  maxCombo: number
  pop: JudgePop | null
  transpose: number
  rate: number
  ignoreOctave: boolean
  loop: LoopSelection | null
  /** 지금 부르는 회차(1부터) */
  loopRound: number
  loopRounds: LoopRound[]
  /** 정해진 횟수를 다 돌았는지 */
  loopDone: boolean
  /** 곡이 끝까지 재생됐는지 */
  ended: boolean
}

export class SingSession {
  readonly song: Song
  readonly engine: Engine
  /** 지금 부르는 판의 프레임(시간 오름차순). 되돌아가면 그 뒤는 지워진다. */
  frames: PitchFrame[] = []
  /** 구간 반복에서 바로 앞 회차의 프레임(비교용) */
  ghostFrames: PitchFrame[] = []
  /**
   * 구간 반복 중 시간이 되돌아가며 잘라 낸 프레임.
   * 반복 이음새에서 다음 회차의 프레임이 loop 이벤트보다 먼저 오면 직전 회차가 여기에 남는다.
   */
  private cutFrames: PitchFrame[] = []
  /** 노트별 판정. 아직 부르지 않은 노트는 null. */
  readonly results: (NoteResult | null)[]
  /** 다음에 판정할 노트. 이보다 앞의 노트는 이번 판에서 판정이 끝났다. */
  nextIndex = 0
  ignoreOctave = false

  private readonly highThreshold: number
  private readonly sungRange = new SungRangeTracker()
  private readonly listeners = new Set<() => void>()
  private readonly unsubscribers: (() => void)[]
  private loop: LoopSelection | null = null
  private loopNotes: [number, number] = [0, 0]
  private loopRounds: LoopRound[] = []
  private loopDone = false
  private combo = 0
  private maxCombo = 0
  private pop: JudgePop | null = null
  private ended = false
  private hud: HudState

  constructor(song: Song, engine: Engine) {
    this.song = song
    this.engine = engine
    this.results = song.notes.map(() => null)
    this.highThreshold = highNoteThreshold(song.notes)
    const { transport, pitch } = engine
    this.unsubscribers = [
      pitch.subscribe((frame) => this.onFrame(frame)),
      transport.on('state', () => this.emit()),
      transport.on('loop', ({ done }) => this.onLoop(done)),
      transport.on('end', () => this.onEnd()),
    ]
    this.hud = this.buildHud()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): HudState => this.hud

  judgeOptions(): JudgeOptions {
    return { transpose: this.engine.transport.transpose, ignoreOctave: this.ignoreOctave }
  }

  /**
   * 그리기 루프가 매 프레임 부른다. 끝난 노트를 판정하고 현재 곡 시간을 돌려준다.
   * 판정이 생겼을 때만 구독자에게 알린다.
   */
  update(): number {
    const { transport } = this.engine
    const now = transport.now()
    if (transport.isCountIn()) return now
    const { notes } = this.song
    const limit = this.loop ? this.loopNotes[1] : notes.length
    let changed = false
    while (this.nextIndex < limit) {
      const note = notes[this.nextIndex]
      if (note.start + note.duration + FINALIZE_DELAY > now) break
      this.finalize(this.nextIndex)
      this.nextIndex += 1
      changed = true
    }
    if (changed) this.emit()
    return now
  }

  play(): void {
    void this.engine.transport.play()
  }

  pause(): void {
    this.engine.transport.pause()
  }

  togglePlay(): void {
    if (this.engine.transport.state === 'playing') this.pause()
    else if (this.loop && this.loopDone) this.replayLoop()
    else this.play()
  }

  /** 처음(구간 반복 중이면 구간 시작)으로 돌아가 기록을 지운다. 재생은 호출한 쪽에서 한다. */
  restart(): void {
    this.engine.transport.stop()
    this.combo = 0
    this.pop = null
    this.ghostFrames = []
    this.cutFrames = []
    if (this.loop) {
      this.loopRounds = []
      this.loopDone = false
      this.frames.length = lowerBound(this.frames, this.loopEntry())
      this.nextIndex = this.loopNotes[0]
    } else {
      this.results.fill(null)
      this.frames = []
      this.nextIndex = 0
      this.maxCombo = 0
      this.ended = false
      this.sungRange.reset()
    }
    this.emit()
  }

  setTranspose(semitones: number): void {
    const clamped = Math.max(TRANSPOSE_MIN, Math.min(TRANSPOSE_MAX, Math.round(semitones)))
    this.engine.transport.setTranspose(clamped)
    this.emit()
  }

  setRate(rate: number): void {
    this.engine.transport.setRate(rate)
    this.emit()
  }

  setIgnoreOctave(ignore: boolean): void {
    this.ignoreOctave = ignore
    this.emit()
  }

  /** 구간 반복을 걸고 구간 시작(카운트인 포함)부터 재생한다. */
  startLoop(selection: LoopSelection): void {
    const { transport } = this.engine
    transport.pause()
    transport.setLoop({
      start: selection.start,
      end: selection.end,
      countInBeats: selection.countInBeats,
      repeat: selection.repeat,
    })
    transport.stop()
    this.loop = selection
    this.loopNotes = noteIndexRange(this.song.notes, selection.start, selection.end)
    this.loopRounds = []
    this.loopDone = false
    this.ghostFrames = []
    this.cutFrames = []
    this.frames.length = lowerBound(this.frames, this.loopEntry())
    this.nextIndex = this.loopNotes[0]
    this.combo = 0
    this.pop = null
    this.ended = false
    this.emit()
    void transport.play()
  }

  /** 정해진 횟수를 다 돈 뒤 같은 구간을 다시 돈다. 회차 기록은 이어진다. */
  replayLoop(): void {
    if (!this.loop) return
    this.beginNextRound()
    this.loopDone = false
    this.emit()
    void this.engine.transport.play()
  }

  /** 반복을 풀고 지금 위치에서 이어 부른다. */
  clearLoop(resume = true): void {
    if (!this.loop) return
    const { transport } = this.engine
    const now = transport.now()
    transport.setLoop(null)
    this.loop = null
    this.loopDone = false
    this.ghostFrames = []
    this.cutFrames = []
    // 부르다 만 노트는 판정하지 않고 다음 노트부터 이어 간다
    this.nextIndex = this.song.notes.findIndex((note) => note.start >= now - 1e-3)
    if (this.nextIndex < 0) this.nextIndex = this.song.notes.length
    this.emit()
    if (resume && transport.state !== 'playing') void transport.play()
  }

  summary(): ScoreSummary {
    return summarize(this.song.notes, this.results, this.highThreshold)
  }

  /** 소절별 점수(0~100). 부르지 않은 소절은 null. */
  phraseScores(): (number | null)[] {
    return this.song.phrases.map((phrase) => {
      const [from, to] = noteIndexRange(this.song.notes, phrase.start, phrase.end)
      const summary = summarize(this.song.notes, this.results, this.highThreshold, from, to)
      return summary.judged > 0 ? summary.total : null
    })
  }

  /** 이번 판에서 부른 최저·최고음(MIDI) */
  sungPitchRange(): { lowMidi: number; highMidi: number } | null {
    return this.sungRange.range()
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe()
    this.listeners.clear()
    this.engine.dispose()
  }

  private loopEntry(): number {
    return this.loop ? loopEntryTime(this.song, this.loop) : 0
  }

  private onFrame(frame: PitchFrame): void {
    const { transport } = this.engine
    if (transport.state !== 'playing' || transport.isCountIn()) return
    const frames = this.frames
    const last = frames[frames.length - 1]
    // 시간이 되돌아갔으면(처음부터, 반복) 그 뒤의 옛 프레임을 지운다
    if (last && frame.time <= last.time) {
      const keep = lowerBound(frames, frame.time)
      if (this.loop) this.cutFrames = frames.slice(keep)
      frames.length = keep
    }
    frames.push(frame)
    this.sungRange.add(frame)
  }

  private finalize(index: number, frames: PitchFrame[] = this.frames): void {
    const result = judgeNote(this.song.notes[index], frames, this.judgeOptions())
    this.results[index] = result
    this.combo = result.grade === 'bad' ? 0 : this.combo + 1
    this.maxCombo = Math.max(this.maxCombo, this.combo)
    this.pop = {
      seq: (this.pop?.seq ?? 0) + 1,
      noteIndex: index,
      grade: result.grade,
      combo: this.combo,
      at: performance.now(),
    }
  }

  private onLoop(done: boolean): void {
    if (!this.loop) return
    const [from, to] = this.loopNotes
    // 엔진에 따라 다음 회차의 프레임이 이 이벤트보다 먼저 올 수 있다. 그때는 잘라 둔 프레임이 방금 끝난 회차다.
    const early = this.wrappedBeforeLoopEvent()
    const roundFrames = early ? this.cutFrames : this.frames
    for (let i = Math.max(from, this.nextIndex); i < to; i++) this.finalize(i, roundFrames)
    this.nextIndex = to
    const score = summarize(this.song.notes, this.results, this.highThreshold, from, to).total
    this.loopRounds = [...this.loopRounds, { round: this.loopRounds.length + 1, score }]
    if (done) this.loopDone = true
    else this.beginNextRound(roundFrames, early)
    this.cutFrames = []
    this.emit()
  }

  /** 아직 판정하지 않은 끝 노트의 프레임이 frames에는 없고 cutFrames에만 있으면, 프레임이 먼저 되돌아간 것이다 */
  private wrappedBeforeLoopEvent(): boolean {
    const [from, to] = this.loopNotes
    if (to <= from || this.nextIndex >= to || this.cutFrames.length === 0) return false
    const lastNote = this.song.notes[to - 1]
    const last = this.frames[this.frames.length - 1]
    if (last && last.time >= lastNote.start) return false
    return this.cutFrames[this.cutFrames.length - 1].time >= lastNote.start
  }

  /**
   * 방금 부른 회차(roundFrames)를 비교용으로 남기고 다음 회차를 받을 준비를 한다.
   * 다음 회차의 프레임이 이미 frames에 들어와 있으면(keepFrames) 지우지 않는다.
   */
  private beginNextRound(roundFrames: PitchFrame[] = this.frames, keepFrames = false): void {
    if (!this.loop) return
    this.ghostFrames = roundFrames.slice(lowerBound(roundFrames, this.loop.start))
    if (!keepFrames) this.frames.length = lowerBound(this.frames, this.loopEntry())
    this.nextIndex = this.loopNotes[0]
  }

  private onEnd(): void {
    for (let i = this.nextIndex; i < this.song.notes.length; i++) this.finalize(i)
    this.nextIndex = this.song.notes.length
    this.ended = true
    this.emit()
  }

  private currentScore(): number | null {
    const [from, to] = this.loop ? [this.loopNotes[0], Math.min(this.loopNotes[1], this.nextIndex)] : [0, this.song.notes.length]
    const summary = summarize(this.song.notes, this.results, this.highThreshold, from, to)
    return summary.judged > 0 ? summary.total : null
  }

  private buildHud(): HudState {
    const { transport } = this.engine
    return {
      transportState: transport.state,
      score: this.currentScore(),
      combo: this.combo,
      maxCombo: this.maxCombo,
      pop: this.pop,
      transpose: transport.transpose,
      rate: transport.rate,
      ignoreOctave: this.ignoreOctave,
      loop: this.loop,
      loopRound: this.loopRounds.length + (this.loopDone ? 0 : 1),
      loopRounds: this.loopRounds,
      loopDone: this.loopDone,
      ended: this.ended,
    }
  }

  private emit(): void {
    this.hud = this.buildHud()
    for (const listener of this.listeners) listener()
  }
}

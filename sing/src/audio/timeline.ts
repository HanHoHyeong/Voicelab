import type { LoopRange } from '../core/contracts'

/**
 * 재생 타임라인: "오디오 시각(AudioContext 시각) ↔ 곡 시간" 대응을 구간 목록으로 관리한다.
 *
 * 소리는 미리(lookahead) 예약하므로 "예약이 끝난 지점(horizon)"과 "지금 귀에 들리는 지점"이 다르다.
 * - 예약 쪽: plan()이 horizon을 앞으로 밀면서 채워야 할 곡 시간 창을 돌려준다.
 *   반복 끝·곡 끝을 만나면 거기서 구간을 닫고, 다음 회차 구간을 이어 붙인다.
 * - 듣는 쪽: positionAt()이 임의 오디오 시각의 곡 시간을 돌려주고,
 *   advanceHeard()가 그 시각까지 지나간 경계(회차 끝, 곡 끝)를 알려 준다.
 * 속도 변경은 horizon에서 새 구간을 시작하는 것으로 표현하므로 위치가 튀지 않는다.
 * Web Audio에 의존하지 않는 순수 로직이다.
 */

export type Boundary = { kind: 'loop'; iteration: number; done: boolean } | { kind: 'end' }

export interface PlanWindow {
  /** 창이 시작하는 오디오 시각 */
  ctxFrom: number
  /** 창이 덮는 곡 시간 [songFrom, songTo) */
  songFrom: number
  songTo: number
  rate: number
  /** 재생 시작·회차 시작 직후의 첫 창. 이미 울리고 있어야 할 음을 이어 붙여야 한다. */
  entry: boolean
  /** songTo에서 구간이 끝난다(반복 끝 또는 곡 끝). 울리던 음을 그 시각에 모두 끊어야 한다. */
  boundary: boolean
  /** 이 구간이 끝나는 곡 시간(반복 끝 또는 곡 끝) */
  limit: number
}

interface Segment {
  ctxStart: number
  /** 열려 있는 동안은 Infinity */
  ctxEnd: number
  songStart: number
  /** 닫힐 때 확정되는 끝 곡 시간 */
  songEnd: number
  rate: number
  /** 이 구간 끝에서 일어나는 일. 속도 변경으로 닫힌 구간은 null. 알린 뒤에는 null로 바꾼다. */
  boundary: Boundary | null
}

/** plan() 한 번에 처리할 회차 수 상한(아주 짧은 구간이 무한 루프를 만들지 않게) */
const MAX_WRAPS_PER_PLAN = 16

export class Timeline {
  private readonly duration: number
  private readonly entryOf: (loop: LoopRange) => number
  private segments: Segment[] = []
  private plannedCtx = 0
  private plannedSong = 0
  private terminal = false
  private entryPending = false
  private loop: LoopRange | null = null
  private iteration = 0
  private rate = 1

  /** entryOf: 반복 구간 한 회차가 시작되는 곡 시간(카운트인 첫 박)을 구한다 */
  constructor(duration: number, entryOf: (loop: LoopRange) => number) {
    this.duration = duration
    this.entryOf = entryOf
  }

  /** 재생 구간이 잡혀 있는지 */
  get active(): boolean {
    return this.segments.length > 0
  }

  /** 예약이 끝난 오디오 시각. 속도·키 변경은 이 시각부터 적용된다. */
  get horizon(): number {
    return this.plannedCtx
  }

  /** 반복 한 회차가 시작되는 곡 시간(카운트인 포함) */
  loopEntry(): number {
    return this.loop ? this.entryOf(this.loop) : 0
  }

  /** songPos가 오디오 시각 ctxStart에 놓이도록 재생 구간을 새로 시작한다. */
  begin(ctxStart: number, songPos: number, iteration: number): void {
    this.segments = [
      { ctxStart, ctxEnd: Infinity, songStart: songPos, songEnd: songPos, rate: this.rate, boundary: null },
    ]
    this.plannedCtx = ctxStart
    this.plannedSong = songPos
    this.iteration = iteration
    this.terminal = false
    this.entryPending = true
  }

  clear(): void {
    this.segments = []
    this.terminal = false
    this.entryPending = false
  }

  /**
   * 반복 구간을 바꾼다. 재생 중이고 이미 예약한 소리를 그대로 두고 이어 갈 수 있으면 true,
   * 예약을 버리고 다시 시작해야 하면 false를 돌려준다.
   */
  setLoop(loop: LoopRange | null): boolean {
    const hadPendingBoundary = this.segments.some((segment) => segment.boundary !== null)
    this.loop = loop
    this.iteration = 0
    if (!this.active) return true
    if (this.terminal || hadPendingBoundary) return false
    return this.plannedSong < this.limit()
  }

  setRate(rate: number): void {
    this.rate = rate
    if (!this.active || this.terminal) return
    const last = this.segments[this.segments.length - 1]
    if (last.rate === rate) return
    if (this.plannedCtx <= last.ctxStart) {
      last.rate = rate
      return
    }
    last.ctxEnd = this.plannedCtx
    last.songEnd = this.plannedSong
    this.segments.push({
      ctxStart: this.plannedCtx,
      ctxEnd: Infinity,
      songStart: this.plannedSong,
      songEnd: this.plannedSong,
      rate,
      boundary: null,
    })
  }

  /** horizon을 untilCtx까지 밀고, 그 사이에 소리를 채워야 할 창들을 돌려준다. */
  plan(untilCtx: number): PlanWindow[] {
    const windows: PlanWindow[] = []
    let wraps = 0
    while (this.active && !this.terminal && this.plannedCtx < untilCtx) {
      const segment = this.segments[this.segments.length - 1]
      const limit = this.limit()
      const ctxAtLimit = this.plannedCtx + Math.max(0, limit - this.plannedSong) / segment.rate
      const reaches = ctxAtLimit <= untilCtx
      const ctxTo = reaches ? ctxAtLimit : untilCtx
      const songTo = reaches ? limit : this.plannedSong + (untilCtx - this.plannedCtx) * segment.rate
      windows.push({
        ctxFrom: this.plannedCtx,
        songFrom: this.plannedSong,
        songTo,
        rate: segment.rate,
        entry: this.entryPending,
        boundary: reaches,
        limit,
      })
      this.entryPending = false
      this.plannedCtx = ctxTo
      this.plannedSong = songTo
      if (!reaches) break

      segment.ctxEnd = ctxTo
      segment.songEnd = limit
      if (!this.loop) {
        segment.boundary = { kind: 'end' }
        this.terminal = true
        break
      }
      this.iteration += 1
      const done = this.loop.repeat != null && this.iteration >= this.loop.repeat
      segment.boundary = { kind: 'loop', iteration: this.iteration, done }
      if (done) {
        this.terminal = true
        break
      }
      const entry = this.loopEntry()
      this.segments.push({
        ctxStart: ctxTo,
        ctxEnd: Infinity,
        songStart: entry,
        songEnd: entry,
        rate: this.rate,
        boundary: null,
      })
      this.plannedSong = entry
      this.entryPending = true
      wraps += 1
      if (wraps >= MAX_WRAPS_PER_PLAN) break
    }
    return windows
  }

  /** 오디오 시각 ctx에 해당하는 곡 시간. 시작 전이면 시작 위치, 끝난 뒤면 끝 위치로 고정된다. */
  positionAt(ctx: number): number {
    const segments = this.segments
    if (segments.length === 0) return 0
    if (ctx <= segments[0].ctxStart) return segments[0].songStart
    for (const segment of segments) {
      if (ctx < segment.ctxEnd) {
        const position = segment.songStart + (ctx - segment.ctxStart) * segment.rate
        return segment.ctxEnd === Infinity ? Math.min(position, this.limit()) : Math.min(position, segment.songEnd)
      }
    }
    return segments[segments.length - 1].songEnd
  }

  /** 듣는 시각이 ctx까지 왔을 때, 그 사이에 지나간 경계를 순서대로 돌려준다(각 경계는 한 번만). */
  advanceHeard(ctx: number): Boundary[] {
    const passed: Boundary[] = []
    while (this.segments.length > 0 && this.segments[0].ctxEnd <= ctx) {
      const segment = this.segments[0]
      if (segment.boundary) {
        passed.push(segment.boundary)
        segment.boundary = null
      }
      // 마지막 구간은 위치 계산에 필요하므로 남겨 둔다
      if (this.segments.length === 1) break
      this.segments.shift()
    }
    return passed
  }

  private limit(): number {
    return this.loop ? this.loop.end : this.duration
  }
}

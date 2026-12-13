/**
 * 화면 표시용 간이 판정. 순수 함수만 둔다.
 * 실제 채점(김대환)이 오면 이 파일의 결과 타입(NoteResult, ScoreSummary)을 채우는 쪽만 바꾸면 된다.
 *
 * 용어: 올림음(bendUp)은 음 시작을 아래에서 끌어올리는 것, 내림음(bendDown)은 음 끝을 아래로 떨어뜨리는 것으로 본다.
 */
import type { PitchFrame } from '../../core/contracts'
import { centsOff, centsOffIgnoringOctave } from '../../core/music'
import type { Note, Technique } from '../../core/types'

export type Grade = 'perfect' | 'great' | 'good' | 'bad'

export const GRADES: Grade[] = ['perfect', 'great', 'good', 'bad']

export interface JudgeOptions {
  /** 키 변경량(반음). 기준음은 note.midi + transpose. */
  transpose: number
  /** true면 옥타브 차이를 무시한다(centsOffIgnoringOctave). */
  ignoreOctave: boolean
  /** 맞았다고 보는 오차 한계(cent). 기본 50. */
  toleranceCents?: number
}

export const DEFAULT_TOLERANCE_CENTS = 50
/** 이 값보다 신뢰도가 낮은 프레임은 소리가 없는 것으로 본다 */
export const MIN_CLARITY = 0.5
/** 프레임 하나가 대표하는 최대 시간(초). 프레임이 끊기면 그 뒤는 무음으로 본다. */
const MAX_FRAME_SPAN = 0.06
/** 다음 프레임이 아직 없을 때(실시간) 마지막 프레임이 대표하는 시간 */
const LIVE_FRAME_SPAN = 0.03
/** 음 시작이 이만큼 늦어도 박자가 맞은 것으로 본다(초) */
const ONSET_TOLERANCE = 0.15
/** 올림음·내림음으로 보는 최소 음정 차(cent) */
const BEND_MIN_CENTS = 50

export type RunKind = 'hit' | 'high' | 'low'

/** 노트 안에서 같은 판정이 이어진 구간(곡 시간) */
export interface PitchRun {
  start: number
  end: number
  kind: RunKind
}

export interface VibratoInfo {
  detected: boolean
  /** 떨림 빠르기(Hz) */
  rateHz: number
  /** 떨림 폭(중심에서 한쪽, cent) */
  extentCents: number
}

export interface NoteResult {
  /** 판정에 쓴 기준음(MIDI, 키 변경 반영) */
  targetMidi: number
  /** 한계 안에 든 시간 비율 0~1 */
  accuracy: number
  /** 소리를 낸 시간 비율 0~1 */
  voicedRatio: number
  /** 평균 오차(cent). 소리가 없었으면 null. */
  meanCents: number | null
  /** 음 시작이 늦은 정도(초). 소리가 없었으면 null. */
  onsetDelay: number | null
  timingOk: boolean
  grade: Grade
  runs: PitchRun[]
  vibrato: VibratoInfo
  bendUp: boolean
  bendDown: boolean
  /** 롱톤을 끝까지 유지했는지 */
  longToneHeld: boolean
}

export function isVoiced(frame: PitchFrame): boolean {
  return frame.midi !== null && frame.clarity >= MIN_CLARITY
}

/** 부른 음이 기준음보다 몇 cent 높은지. ignoreOctave면 옥타브 차이를 접는다. */
export function centsError(sungMidi: number, targetMidi: number, ignoreOctave: boolean): number {
  return ignoreOctave ? centsOffIgnoringOctave(sungMidi, targetMidi) : centsOff(sungMidi, targetMidi)
}

/** time 이상인 첫 프레임의 위치. frames는 시간 오름차순이어야 한다. */
export function lowerBound(frames: PitchFrame[], time: number): number {
  let lo = 0
  let hi = frames.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (frames[mid].time < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function gradeFor(accuracy: number, meanCents: number | null): Grade {
  if (accuracy >= 0.9 && meanCents !== null && Math.abs(meanCents) <= 12) return 'perfect'
  if (accuracy >= 0.75) return 'great'
  if (accuracy >= 0.5) return 'good'
  return 'bad'
}

interface Point {
  time: number
  cents: number
}

/** 앞뒤 window/2 범위의 평균(떨림을 지운 중심 음정) */
function movingCenter(points: Point[], window: number): number[] {
  const centers: number[] = []
  let from = 0
  let to = 0
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const lo = points[i].time - window / 2
    const hi = points[i].time + window / 2
    while (to < points.length && points[to].time <= hi) sum += points[to++].cents
    while (points[from].time < lo) sum -= points[from++].cents
    centers.push(sum / (to - from))
  }
  return centers
}

/**
 * 비브라토 검출. 중심 음정을 뺀 뒤 봉우리·골을 찾아, 반주기가 약 4~8Hz에 해당하고
 * 폭이 20 cent 이상인 흔들림이 두 주기 넘게 이어지면 비브라토로 본다.
 */
export function detectVibrato(points: Point[]): VibratoInfo {
  const none: VibratoInfo = { detected: false, rateHz: 0, extentCents: 0 }
  if (points.length < 8) return none
  const centers = movingCenter(points, 0.25)
  const detrended = points.map((p, i) => p.cents - centers[i])

  // 15 cent 이상 되돌아올 때만 꺾인 것으로 본다(잔떨림 무시)
  const reversal = 15
  const extrema: number[] = []
  let hi = 0
  let lo = 0
  let direction = 0
  for (let i = 1; i < detrended.length; i++) {
    if (detrended[i] > detrended[hi]) hi = i
    if (detrended[i] < detrended[lo]) lo = i
    if (direction >= 0 && detrended[hi] - detrended[i] >= reversal) {
      extrema.push(hi)
      direction = -1
      lo = i
    } else if (direction <= 0 && detrended[i] - detrended[lo] >= reversal) {
      extrema.push(lo)
      direction = 1
      hi = i
    }
  }

  let best = { count: 0, timeSum: 0, swingSum: 0 }
  let run = { count: 0, timeSum: 0, swingSum: 0 }
  for (let i = 1; i < extrema.length; i++) {
    const halfPeriod = points[extrema[i]].time - points[extrema[i - 1]].time
    const swing = Math.abs(detrended[extrema[i]] - detrended[extrema[i - 1]])
    // 반주기 50~140ms(약 3.6~10Hz), 봉우리-골 40 cent 이상. 평균 빠르기는 아래에서 4~8Hz로 다시 거른다.
    if (halfPeriod >= 0.05 && halfPeriod <= 0.14 && swing >= 40) {
      run = { count: run.count + 1, timeSum: run.timeSum + halfPeriod, swingSum: run.swingSum + swing }
      if (run.count > best.count) best = run
    } else {
      run = { count: 0, timeSum: 0, swingSum: 0 }
    }
  }
  if (best.count < 4) return none
  const rateHz = best.count / (2 * best.timeSum)
  if (rateHz < 4 || rateHz > 8) return none
  return { detected: true, rateHz, extentCents: best.swingSum / best.count / 2 }
}

/** 음 시작을 아래에서 끌어올렸는지 */
export function detectBendUp(points: Point[], note: Note, tolerance = DEFAULT_TOLERANCE_CENTS): boolean {
  const window = Math.min(0.35, note.duration * 0.5)
  const first = points[0]
  if (!first || first.time - note.start > 0.12 || first.cents > -BEND_MIN_CENTS) return false
  return points.some((p) => p.time - note.start <= window && Math.abs(p.cents) <= tolerance)
}

/** 맞게 부르다가 음 끝을 아래로 떨어뜨렸는지 */
export function detectBendDown(points: Point[], note: Note, tolerance = DEFAULT_TOLERANCE_CENTS): boolean {
  const end = note.start + note.duration
  const window = Math.min(0.35, note.duration * 0.5)
  const tail = points.filter((p) => p.time >= end - window)
  if (tail.length < 2) return false
  const last = tail[tail.length - 1]
  if (end - last.time > 0.12 || last.cents > -BEND_MIN_CENTS) return false
  return points.some((p) => p.time < last.time && Math.abs(p.cents) <= tolerance)
}

function hasTechnique(note: Note, technique: Technique): boolean {
  return note.techniques?.includes(technique) ?? false
}

/**
 * 노트 하나를 판정한다.
 * @param frames 시간 오름차순 프레임(곡 전체를 넘겨도 된다)
 * @param upTo 이 시각까지만 본다(부르는 중인 노트의 실시간 표시용)
 */
export function judgeNote(note: Note, frames: PitchFrame[], options: JudgeOptions, upTo = Infinity): NoteResult {
  const tolerance = options.toleranceCents ?? DEFAULT_TOLERANCE_CENTS
  const targetMidi = note.midi + options.transpose
  const noteEnd = note.start + note.duration
  const end = Math.min(noteEnd, upTo)
  const elapsed = Math.max(0, end - note.start)

  interface Sample extends Point {
    start: number
    end: number
    voiced: boolean
  }
  const samples: Sample[] = []
  for (let i = lowerBound(frames, note.start); i < frames.length && frames[i].time < end; i++) {
    const frame = frames[i]
    const next = frames[i + 1]
    const spanEnd = Math.min(next ? next.time : frame.time + LIVE_FRAME_SPAN, frame.time + MAX_FRAME_SPAN, end)
    // 첫 프레임은 음 시작까지 당겨서, 프레임 간격만큼의 빈틈을 틀린 것으로 세지 않는다
    const spanStart = samples.length === 0 && frame.time - note.start <= MAX_FRAME_SPAN ? note.start : frame.time
    const voiced = isVoiced(frame)
    samples.push({
      time: frame.time,
      start: spanStart,
      end: spanEnd,
      voiced,
      cents: voiced ? centsError(frame.midi as number, targetMidi, options.ignoreOctave) : 0,
    })
  }

  const points: Point[] = samples.filter((s) => s.voiced)
  const vibrato = detectVibrato(points)
  // 비브라토 중에는 떨림의 중심이 맞으면 맞은 것으로 본다
  const centers = vibrato.detected ? movingCenter(points, 1 / vibrato.rateHz) : null

  // 음 시작(과 내림음 표기 노트의 끝)은 끌어올리거나 떨어뜨려도 틀린 것으로 세지 않는다
  const attackGrace = hasTechnique(note, 'bendUp') ? Math.min(0.3, note.duration * 0.35) : Math.min(0.1, note.duration * 0.25)
  const releaseGrace = hasTechnique(note, 'bendDown') ? Math.min(0.3, note.duration * 0.35) : 0

  const runs: PitchRun[] = []
  let hitTime = 0
  let voicedTime = 0
  let ignoredTime = 0
  let centsSum = 0
  let centsWeight = 0
  let pointIndex = 0
  for (const sample of samples) {
    const span = Math.max(0, sample.end - sample.start)
    if (!sample.voiced) continue
    voicedTime += span
    const center = centers ? centers[pointIndex] : sample.cents
    pointIndex += 1
    const error = Math.abs(center) < Math.abs(sample.cents) ? center : sample.cents
    let kind: RunKind = 'hit'
    if (Math.abs(error) > tolerance) {
      const inGrace = sample.time < note.start + attackGrace || (error < 0 && sample.time >= noteEnd - releaseGrace)
      if (inGrace) {
        ignoredTime += span
        continue
      }
      kind = error > 0 ? 'high' : 'low'
    } else {
      hitTime += span
    }
    centsSum += center * span
    centsWeight += span
    const last = runs[runs.length - 1]
    if (last && last.kind === kind && sample.start - last.end < 1e-6) last.end = sample.end
    else runs.push({ start: sample.start, end: sample.end, kind })
  }

  const judgedTime = elapsed - ignoredTime
  const accuracy = judgedTime > 1e-6 ? Math.min(1, hitTime / judgedTime) : 0
  const voicedRatio = elapsed > 1e-6 ? Math.min(1, voicedTime / elapsed) : 0
  const meanCents = centsWeight > 0 ? centsSum / centsWeight : null
  const firstVoiced = samples.find((s) => s.voiced)
  const onsetDelay = firstVoiced ? firstVoiced.start - note.start : null

  return {
    targetMidi,
    accuracy,
    voicedRatio,
    meanCents,
    onsetDelay,
    timingOk: onsetDelay !== null && onsetDelay <= ONSET_TOLERANCE,
    grade: gradeFor(accuracy, meanCents),
    runs,
    vibrato,
    bendUp: detectBendUp(points, note, tolerance),
    bendDown: detectBendDown(points, note, tolerance),
    longToneHeld: voicedRatio >= 0.85 && accuracy >= 0.7,
  }
}

export const TECHNIQUES: Technique[] = ['bendUp', 'bendDown', 'vibrato', 'longTone']

export interface TechniqueScore {
  /** 곡에 표기된 노트 수(판정된 것만) */
  marked: number
  /** 그중 성공한 수 */
  success: number
  /** 0~100. 표기된 노트가 없으면 null. */
  score: number | null
}

export interface ScoreSummary {
  /** 총점 0~100 */
  total: number
  /** 음정/박자 0~100 */
  pitchTiming: number | null
  /** 고음 0~100. 고음 노트가 없으면 null. */
  highNote: number | null
  techniques: Record<Technique, TechniqueScore>
  /** 판정된 노트 수 */
  judged: number
  counts: Record<Grade, number>
}

export function techniqueSucceeded(result: NoteResult, technique: Technique): boolean {
  switch (technique) {
    case 'vibrato':
      return result.vibrato.detected
    case 'bendUp':
      return result.bendUp
    case 'bendDown':
      return result.bendDown
    case 'longTone':
      return result.longToneHeld
  }
}

/** 곡 음역의 위쪽 30%를 고음으로 본다(원키 기준 MIDI) */
export function highNoteThreshold(notes: Note[]): number {
  let low = Infinity
  let high = -Infinity
  for (const note of notes) {
    low = Math.min(low, note.midi)
    high = Math.max(high, note.midi)
  }
  return low + (high - low) * 0.7
}

const WEIGHT_PITCH = 0.6
const WEIGHT_HIGH = 0.1
const WEIGHT_TECHNIQUE = 0.075

/**
 * 판정 결과를 항목별 점수로 모은다. results[i]는 notes[i]의 결과이고, 없는 노트(null)는 건너뛴다.
 * from/to로 노트 범위(끝 제외)를 좁힐 수 있다(소절·반복 회차 점수).
 */
export function summarize(
  notes: Note[],
  results: ArrayLike<NoteResult | null | undefined>,
  highThresholdMidi: number,
  from = 0,
  to = notes.length,
): ScoreSummary {
  const counts: Record<Grade, number> = { perfect: 0, great: 0, good: 0, bad: 0 }
  const techniques = Object.fromEntries(
    TECHNIQUES.map((t) => [t, { marked: 0, success: 0, score: null }]),
  ) as Record<Technique, TechniqueScore>
  let judged = 0
  let durationSum = 0
  let accuracySum = 0
  let timingOk = 0
  let highDuration = 0
  let highAccuracy = 0

  for (let i = Math.max(0, from); i < Math.min(to, notes.length); i++) {
    const result = results[i]
    if (!result) continue
    const note = notes[i]
    judged += 1
    counts[result.grade] += 1
    durationSum += note.duration
    accuracySum += result.accuracy * note.duration
    if (result.timingOk) timingOk += 1
    if (note.midi >= highThresholdMidi) {
      highDuration += note.duration
      highAccuracy += result.accuracy * note.duration
    }
    for (const technique of note.techniques ?? []) {
      techniques[technique].marked += 1
      if (techniqueSucceeded(result, technique)) techniques[technique].success += 1
    }
  }

  const pitchTiming = judged > 0 ? ((accuracySum / durationSum) * 0.8 + (timingOk / judged) * 0.2) * 100 : null
  const highNote = highDuration > 0 ? (highAccuracy / highDuration) * 100 : null
  let weighted = 0
  let weightSum = 0
  if (pitchTiming !== null) {
    weighted += pitchTiming * WEIGHT_PITCH
    weightSum += WEIGHT_PITCH
  }
  if (highNote !== null) {
    weighted += highNote * WEIGHT_HIGH
    weightSum += WEIGHT_HIGH
  }
  for (const technique of TECHNIQUES) {
    const entry = techniques[technique]
    if (entry.marked === 0) continue
    entry.score = (entry.success / entry.marked) * 100
    weighted += entry.score * WEIGHT_TECHNIQUE
    weightSum += WEIGHT_TECHNIQUE
  }

  return {
    total: weightSum > 0 ? weighted / weightSum : 0,
    pitchTiming,
    highNote,
    techniques,
    judged,
    counts,
  }
}

/** [from, to) 시간 범위에 시작하는 노트의 인덱스 범위(끝 제외). notes는 시작 시각 오름차순. */
export function noteIndexRange(notes: Note[], from: number, to: number): [number, number] {
  let first = notes.length
  let last = notes.length
  for (let i = 0; i < notes.length; i++) {
    if (first === notes.length && notes[i].start >= from - 1e-6) first = i
    if (notes[i].start >= to - 1e-6) {
      last = i
      break
    }
  }
  return [Math.min(first, last), last]
}

/** 부른 음의 최저·최고(MIDI, 반음 단위). 잡음 한두 프레임은 버린다. */
export class SungRangeTracker {
  private counts = new Uint16Array(128)

  add(frame: PitchFrame): void {
    if (!isVoiced(frame)) return
    const bin = Math.round(frame.midi as number)
    if (bin >= 0 && bin < 128 && this.counts[bin] < 65535) this.counts[bin] += 1
  }

  reset(): void {
    this.counts.fill(0)
  }

  /** 같은 반음에 minFrames 프레임 이상 머문 음만 센다 */
  range(minFrames = 3): { lowMidi: number; highMidi: number } | null {
    let low = -1
    let high = -1
    for (let bin = 0; bin < 128; bin++) {
      if (this.counts[bin] < minFrames) continue
      if (low < 0) low = bin
      high = bin
    }
    return low < 0 ? null : { lowMidi: low, highMidi: high }
  }
}

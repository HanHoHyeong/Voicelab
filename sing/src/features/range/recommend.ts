import { midiToNoteName, songPitchRange } from '../../core/music'
import type { KeyRecommendation, Note, Song, VocalRange } from '../../core/types'

/** 추천하는 키 변경 범위(반음). 노래방 리모컨과 같은 폭이다. */
export const MIN_SHIFT = -6
export const MAX_SHIFT = 6

/** 고음 초과를 저음 초과보다 얼마나 더 나쁘게 볼지 */
const HIGH_OVERFLOW_WEIGHT = 2

/** 어떤 키에서 곡이 사용자 음역에 얼마나 맞는지 */
export interface KeyFit {
  /** 키 변경량(반음). 음수 = 낮춤. */
  semitones: number
  /** 이 키에서 곡의 최저/최고음 */
  lowMidi: number
  highMidi: number
  /** 음역을 벗어나는 반음 수(0이면 들어옴) */
  overflowLow: number
  overflowHigh: number
  /** 곡 전체가 음역 안에 들어오는지 */
  fits: boolean
  /** 노래하는 시간 중 편한 음역 안에 있는 비율(0~1). 화면의 적합도 표시에 쓴다. */
  inRangeRatio: number
  /** 키를 고르는 기준값. 낮을수록 좋고, 전부 들어오면 0이다. */
  cost: number
}

export interface HighPassage {
  /** 기준 이상인 첫 음의 시작, 마지막 음의 끝(곡 시간, 초) */
  start: number
  end: number
  /** 구간 안 최고음(원키 MIDI) */
  peakMidi: number
  /** 기준 이상인 음을 내는 시간의 합(초) */
  highDuration: number
  /** 이 구간이 속한 소절. 소절 밖 노트면 없음. */
  phraseId?: string
  text?: string
}

export interface SongAnalysis {
  /** 원키 기준 최저/최고음 */
  lowMidi: number
  highMidi: number
  /** 주 음역대: 노트 길이로 가중했을 때 노래 시간의 가운데 80%가 머무는 범위 */
  tessituraLowMidi: number
  tessituraHighMidi: number
  /** 노트 길이로 가중한 중앙값 */
  medianMidi: number
  /** 고음 구간을 고른 기준음(이 음 이상) */
  highThresholdMidi: number
  highPassages: HighPassage[]
}

function usesFalsettoLimit(note: Note, range: VocalRange): boolean {
  return range.falsettoHighMidi !== undefined && (note.register === 'falsetto' || note.register === 'head')
}

/** 이 노트를 판단할 사용자의 고음 한도 */
function highLimitFor(note: Note, range: VocalRange): number {
  // 가성·두성 표기 노트는 원곡이 의도한 발성 그대로 부른다고 보고 가성 한도로 판단한다(진성 한도로 보면 필요 이상으로 키를 낮추게 된다).
  if (usesFalsettoLimit(note, range)) return Math.max(range.highMidi, range.falsettoHighMidi!)
  return range.highMidi
}

/** 한 키에서의 적합도를 계산한다. semitones는 −6~+6 밖이어도 계산은 된다. */
export function evaluateKey(song: Song, range: VocalRange, semitones: number): KeyFit {
  if (song.notes.length === 0) {
    return { semitones, lowMidi: 0, highMidi: 0, overflowLow: 0, overflowHigh: 0, fits: true, inRangeRatio: 1, cost: 0 }
  }
  const songRange = songPitchRange(song)
  let overflowHigh = 0
  let total = 0
  let inRange = 0
  for (const note of song.notes) {
    const midi = note.midi + semitones
    const over = midi - highLimitFor(note, range)
    if (over > overflowHigh) overflowHigh = over
    total += note.duration
    if (over <= 0 && midi >= range.lowMidi) inRange += note.duration
  }
  const overflowLow = Math.max(0, range.lowMidi - (songRange.lowMidi + semitones))
  return {
    semitones,
    lowMidi: songRange.lowMidi + semitones,
    highMidi: songRange.highMidi + semitones,
    overflowLow,
    overflowHigh,
    fits: overflowLow === 0 && overflowHigh === 0,
    inRangeRatio: total > 0 ? inRange / total : 1,
    // 제곱으로 더해 초과가 한쪽 끝에만 몰리지 않게 하고, 고음 쪽에 가중치를 둔다.
    cost: overflowLow ** 2 + HIGH_OVERFLOW_WEIGHT * overflowHigh ** 2,
  }
}

/** 키별(−6~+6) 적합도 표. 낮은 키부터 차례로 13개. */
export function keyFitTable(song: Song, range: VocalRange): KeyFit[] {
  const table: KeyFit[] = []
  for (let k = MIN_SHIFT; k <= MAX_SHIFT; k++) table.push(evaluateKey(song, range, k))
  return table
}

/** 표에서 가장 좋은 키: 기준값이 가장 낮고, 같으면 원키에 가까운 쪽 */
export function pickBestKey(table: KeyFit[]): KeyFit {
  return table.reduce((best, fit) => {
    if (fit.cost !== best.cost) return fit.cost < best.cost ? fit : best
    return Math.abs(fit.semitones) < Math.abs(best.semitones) ? fit : best
  })
}

/** 반음 수 표기. 정수면 그대로, 아니면 소수 첫째 자리까지. */
function semis(n: number): string {
  return `${Number.isInteger(n) ? n : n.toFixed(1)}반음`
}

function leftoverText(fit: KeyFit): string {
  if (fit.overflowHigh > 0 && fit.overflowLow > 0) {
    return `최고음은 ${semis(fit.overflowHigh)} 높고 최저음은 ${semis(fit.overflowLow)} 낮게 남아요.`
  }
  if (fit.overflowHigh > 0) return `그래도 최고음이 ${semis(fit.overflowHigh)} 높게 남아요.`
  if (fit.overflowLow > 0) return `대신 최저음이 ${semis(fit.overflowLow)} 낮게 남아요.`
  return ''
}

/** 원키에서 고음 한도를 가장 많이 넘는 노트 */
function tightestHighNote(song: Song, range: VocalRange): Note {
  return song.notes.reduce((worst, note) =>
    note.midi - highLimitFor(note, range) > worst.midi - highLimitFor(worst, range) ? note : worst,
  )
}

function buildReason(song: Song, range: VocalRange, original: KeyFit, best: KeyFit): string {
  const leftover = leftoverText(best)
  if (best.semitones === 0) {
    if (best.fits) {
      return `원키 그대로 곡 전체(${midiToNoteName(original.lowMidi)}~${midiToNoteName(original.highMidi)})가 편한 음역 안에 들어와요.`
    }
    return `음역이 곡보다 좁아 원키가 가장 무난해요. ${leftover}`
  }
  let cause: string
  if (best.semitones < 0) {
    const note = tightestHighNote(song, range)
    const name = midiToNoteName(note.midi)
    const steps = `${-best.semitones}키 낮춤을 추천해요.`
    if (range.falsettoHighMidi === undefined) {
      cause = `최고음(${name})이 편한 음역보다 ${semis(original.overflowHigh)} 높아 ${steps}`
    } else if (usesFalsettoLimit(note, range)) {
      cause = `가성으로 부를 최고음(${name})이 편한 가성 음역보다 ${semis(original.overflowHigh)} 높아 ${steps}`
    } else {
      cause = `진성으로 부를 최고음(${name})이 편한 진성 음역보다 ${semis(original.overflowHigh)} 높아 ${steps}`
    }
  } else {
    cause = `최저음(${midiToNoteName(original.lowMidi)})이 편한 음역보다 ${semis(original.overflowLow)} 낮아 ${best.semitones}키 올림을 추천해요.`
  }
  return leftover ? `${cause} ${leftover}` : cause
}

/**
 * 곡 음역이 사용자 음역 안에 들어오도록 키 변경량(−6~+6)을 추천한다.
 * 들어오는 키가 여럿이면 원키에 가장 가까운 것을, 하나도 없으면 초과가 가장 적은 것을 고른다.
 * 가성 최고음이 있으면 가성·두성 표기 노트는 그 한도로 판단한다.
 */
export function recommendKey(song: Song, range: VocalRange): KeyRecommendation {
  const { lowMidi, highMidi } = songPitchRange(song)
  if (song.notes.length === 0) {
    return {
      semitones: 0,
      songLowMidi: lowMidi,
      songHighMidi: highMidi,
      overflowLow: 0,
      overflowHigh: 0,
      reason: '곡에 멜로디 정보가 없어 원키를 그대로 써요.',
    }
  }
  const table = keyFitTable(song, range)
  const best = pickBestKey(table)
  const original = table.find((fit) => fit.semitones === 0)!
  return {
    semitones: best.semitones,
    songLowMidi: lowMidi,
    songHighMidi: highMidi,
    overflowLow: best.overflowLow,
    overflowHigh: best.overflowHigh,
    reason: buildReason(song, range, original, best),
  }
}

/** 노트 길이로 가중한 음높이 분위수. p는 0~1. 노트가 없으면 NaN. */
export function weightedPitchPercentile(notes: Note[], p: number): number {
  if (notes.length === 0) return Number.NaN
  const sorted = notes.toSorted((a, b) => a.midi - b.midi)
  const total = sorted.reduce((sum, note) => sum + note.duration, 0)
  const goal = total * Math.min(1, Math.max(0, p))
  let acc = 0
  for (const note of sorted) {
    acc += note.duration
    if (acc >= goal) return note.midi
  }
  return sorted[sorted.length - 1].midi
}

/** thresholdMidi 이상인 음이 이어지는 구간을 소절 단위로 묶는다. */
export function findHighPassages(song: Song, thresholdMidi: number): HighPassage[] {
  const passages: HighPassage[] = []
  let current: HighPassage | null = null
  for (const note of song.notes) {
    if (note.midi < thresholdMidi) continue
    const phrase = song.phrases.find((p) => note.start >= p.start && note.start < p.end)
    const end = note.start + note.duration
    if (current && current.phraseId === phrase?.id) {
      current.end = end
      current.highDuration += note.duration
      if (note.midi > current.peakMidi) current.peakMidi = note.midi
      continue
    }
    current = {
      start: note.start,
      end,
      peakMidi: note.midi,
      highDuration: note.duration,
      ...(phrase ? { phraseId: phrase.id, text: phrase.text } : {}),
    }
    passages.push(current)
  }
  return passages
}

export interface AnalyzeOptions {
  /** 고음 구간 기준음. 생략하면 곡 최고음에서 3반음 이내. */
  highThresholdMidi?: number
}

/** 곡 분석: 전체 음역, 노트 길이를 가중한 주 음역대, 고음 구간 목록. 노트가 없으면 null. */
export function analyzeSong(song: Song, options: AnalyzeOptions = {}): SongAnalysis | null {
  if (song.notes.length === 0) return null
  const { lowMidi, highMidi } = songPitchRange(song)
  const highThresholdMidi = options.highThresholdMidi ?? highMidi - 3
  return {
    lowMidi,
    highMidi,
    tessituraLowMidi: weightedPitchPercentile(song.notes, 0.1),
    tessituraHighMidi: weightedPitchPercentile(song.notes, 0.9),
    medianMidi: weightedPitchPercentile(song.notes, 0.5),
    highThresholdMidi,
    highPassages: findHighPassages(song, highThresholdMidi),
  }
}

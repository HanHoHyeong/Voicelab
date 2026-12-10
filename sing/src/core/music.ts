import type { Note, Phrase, Song } from './types'

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440)
}

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

/** 60 -> "C4" */
export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi)
  return `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`
}

/** 부른 음이 기준음보다 몇 cent 높은지(음수 = 낮음) */
export function centsOff(sungMidi: number, targetMidi: number): number {
  return (sungMidi - targetMidi) * 100
}

/**
 * 옥타브 차이를 무시한 cent 오차(-600~600).
 * 남녀 음역 차이로 한 옥타브 낮춰/높여 불러도 맞은 것으로 볼 때 쓴다.
 */
export function centsOffIgnoringOctave(sungMidi: number, targetMidi: number): number {
  const diff = (((sungMidi - targetMidi) % 12) + 12) % 12
  return (diff > 6 ? diff - 12 : diff) * 100
}

export function secondsPerBeat(bpm: number): number {
  return 60 / bpm
}

/** 박 격자를 계산하는 데 필요한 곡 정보 */
export type BeatGrid = Pick<Song, 'bpm' | 'beatsPerBar' | 'bars'>

/**
 * time이 몇 번째 박인지(소수). 마디 시각(bars)이 있으면 첫 마디의 첫 박이 0이고 마디 안은 고르게 나눈다.
 * 첫 마디 앞과 마지막 마디 뒤는 가장 가까운 마디의 길이로 늘인다.
 * 마디 시각이 없으면 0초가 0번째 박인 bpm 격자다.
 */
export function beatPositionAt(grid: BeatGrid, time: number): number {
  const bars = grid.bars
  if (!bars || bars.length < 2) return time / secondsPerBeat(grid.bpm)
  const index = barIndexAt(bars, time)
  return (index + (time - bars[index]) / (bars[index + 1] - bars[index])) * grid.beatsPerBar
}

/** beat번째 박(소수 허용)의 시각. beatPositionAt의 역함수다. */
export function beatTimeOf(grid: BeatGrid, beat: number): number {
  const bars = grid.bars
  if (!bars || bars.length < 2) return beat * secondsPerBeat(grid.bpm)
  const bar = beat / grid.beatsPerBar
  const index = Math.max(0, Math.min(Math.floor(bar), bars.length - 2))
  return bars[index] + (bar - index) * (bars[index + 1] - bars[index])
}

/** time이 들어 있는 마디 번호. 첫 마디 앞이면 0, 마지막 마디 시작 뒤면 그 앞 마디(늘여 쓸 기준). */
function barIndexAt(bars: number[], time: number): number {
  let lo = 0
  let hi = bars.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (bars[mid] <= time) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** 첫 음이 박보다 이만큼(박) 늦게 들어오기까지는 그 박에 맞춰 부른 것으로 본다 */
const LATE_ENTRY_BEATS = 0.25

/**
 * loopStart 앞에 칠 카운트인 beats박의 시각(오름차순). 박 격자 위에 놓으므로 반주의 박과 맞는다.
 * 첫 음이 박에 맞거나 조금 늦으면 그 박 바로 앞 박에서 끝나고,
 * 박 사이에서 들어오면(못갖춘마디) 첫 음 바로 앞 박에서 끝난다.
 */
export function countInTimes(grid: BeatGrid, loopStart: number, beats: number): number[] {
  const count = Math.max(0, Math.floor(beats))
  if (count === 0) return []
  const position = beatPositionAt(grid, loopStart)
  const nearest = Math.round(position)
  const offset = position - nearest
  const last = offset >= -1e-6 && offset < LATE_ENTRY_BEATS ? nearest - 1 : Math.floor(position)
  return Array.from({ length: count }, (_, k) => beatTimeOf(grid, last - count + 1 + k))
}

/** 반복 한 회차가 시작되는 시각(카운트인 첫 박). 카운트인이 없으면 구간 시작이다. */
export function loopEntryTime(grid: BeatGrid, loop: { start: number; countInBeats?: number }): number {
  return countInTimes(grid, loop.start, loop.countInBeats ?? 0)[0] ?? loop.start
}

/** time 시점에 울리는 노트. 없으면 null. notes는 시작 시각 오름차순이어야 한다. */
export function noteAt(notes: Note[], time: number): Note | null {
  let lo = 0
  let hi = notes.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const note = notes[mid]
    if (time < note.start) hi = mid - 1
    else if (time >= note.start + note.duration) lo = mid + 1
    else return note
  }
  return null
}

export function notesInRange(notes: Note[], start: number, end: number): Note[] {
  return notes.filter((n) => n.start + n.duration > start && n.start < end)
}

export function phraseAt(phrases: Phrase[], time: number): Phrase | null {
  return phrases.find((p) => time >= p.start && time < p.end) ?? null
}

/** 원키 기준 곡의 최저/최고음 */
export function songPitchRange(song: Song): { lowMidi: number; highMidi: number } {
  let lowMidi = Infinity
  let highMidi = -Infinity
  for (const note of song.notes) {
    if (note.midi < lowMidi) lowMidi = note.midi
    if (note.midi > highMidi) highMidi = note.midi
  }
  return { lowMidi, highMidi }
}

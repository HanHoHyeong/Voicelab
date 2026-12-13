import type { Song } from '../../core/types'

export const REPEAT_OPTIONS: (number | null)[] = [2, 3, 5, null]
export const COUNT_IN_OPTIONS = [0, 2, 4]
export const LOOP_RATE_OPTIONS = [0.5, 0.75, 1]
export const DEFAULT_REPEAT = 3
export const DEFAULT_COUNT_IN = 4

/**
 * 고른 소절 범위(양 끝 포함)의 이름. 어떤 구간에 든 소절과 딱 맞으면 구간 이름을 쓴다.
 * 구간 끝은 다음 구간 시작이라 마지막 소절 끝과 다를 수 있으므로 시각이 아니라 소절로 비교한다.
 */
export function loopLabel(song: Song, from: number, to: number): string {
  const section = song.sections.find((s) => {
    const range = phrasesWithin(song, s.start, s.end)
    return range !== null && range[0] === from && range[1] === to
  })
  if (section) return section.label
  return from === to ? `소절 ${from + 1}` : `소절 ${from + 1}~${to + 1}`
}

/** 시간 범위에 들어 있는 소절의 위치(양 끝 포함). 없으면 null. */
export function phrasesWithin(song: Song, start: number, end: number): [number, number] | null {
  let from = -1
  let to = -1
  song.phrases.forEach((phrase, index) => {
    if (phrase.start >= start - 1e-6 && phrase.end <= end + 1e-6) {
      if (from < 0) from = index
      to = index
    }
  })
  return from < 0 ? null : [from, to]
}

/**
 * 소절을 눌렀을 때의 새 선택. 이어진 소절만 고를 수 있다.
 * 바로 옆 소절을 누르면 범위가 늘고, 범위의 끝을 누르면 줄고, 그 밖에는 그 소절 하나만 고른다.
 */
export function toggleSelection(selection: [number, number], clicked: number): [number, number] {
  const [from, to] = selection
  if (clicked === from - 1) return [clicked, to]
  if (clicked === to + 1) return [from, clicked]
  if (from !== to && clicked === from) return [from + 1, to]
  if (from !== to && clicked === to) return [from, to - 1]
  return [clicked, clicked]
}

/** 1회차 대비 변화: "+3", "−2", "±0" */
export function formatDelta(delta: number): string {
  const rounded = Math.round(delta)
  if (rounded === 0) return '±0'
  return rounded > 0 ? `+${rounded}` : `−${Math.abs(rounded)}`
}

export function formatRepeat(repeat: number | null): string {
  return repeat === null ? '계속' : `${repeat}회`
}

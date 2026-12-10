import type { VocalRange } from '../../core/types'

/**
 * 음역 변화 기록. 음역대를 저장할 때마다 한 건씩 쌓는다.
 * 지금은 localStorage이고, 성장기록 쪽 저장소가 정해지면 이 파일만 바꾼다.
 */

/** test = 측정값 그대로, adjusted = 측정한 뒤 손으로 고침, manual = 측정 없이 직접 입력 */
export type RangeHistorySource = 'test' | 'adjusted' | 'manual'

export interface RangeHistoryEntry {
  /** ISO 8601 */
  measuredAt: string
  /** 편한 최저음 / 진성 최고음(MIDI) */
  lowMidi: number
  highMidi: number
  /** 가성 최고음(MIDI). 측정하지 않았으면 없음. */
  falsettoHighMidi?: number
  source: RangeHistorySource
}

export interface RangeHistoryFile {
  version: 1
  /** 오래된 것부터 */
  entries: RangeHistoryEntry[]
}

export const RANGE_HISTORY_KEY = 'sw2.range.history'
const MAX_ENTRIES = 200

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStore(): Store | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function isEntry(value: unknown): value is RangeHistoryEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return typeof entry.measuredAt === 'string' && typeof entry.lowMidi === 'number' && typeof entry.highMidi === 'number'
}

export function loadRangeHistory(store: Store | null = defaultStore()): RangeHistoryEntry[] {
  try {
    const raw = store?.getItem(RANGE_HISTORY_KEY)
    if (!raw) return []
    const file = JSON.parse(raw) as Partial<RangeHistoryFile>
    return Array.isArray(file.entries) ? file.entries.filter(isEntry) : []
  } catch {
    return []
  }
}

/** 저장한 음역대를 이력 끝에 붙이고, 붙인 뒤의 전체 이력을 돌려준다. */
export function appendRangeHistory(
  range: VocalRange,
  source: RangeHistorySource,
  store: Store | null = defaultStore(),
): RangeHistoryEntry[] {
  const entry: RangeHistoryEntry = {
    measuredAt: range.measuredAt,
    lowMidi: range.lowMidi,
    highMidi: range.highMidi,
    ...(range.falsettoHighMidi !== undefined ? { falsettoHighMidi: range.falsettoHighMidi } : {}),
    source,
  }
  const entries = [...loadRangeHistory(store), entry].slice(-MAX_ENTRIES)
  const file: RangeHistoryFile = { version: 1, entries }
  try {
    store?.setItem(RANGE_HISTORY_KEY, JSON.stringify(file))
  } catch {
    // 저장 공간이 없어도 화면은 계속 쓸 수 있어야 한다.
  }
  return entries
}

export function clearRangeHistory(store: Store | null = defaultStore()): void {
  store?.removeItem(RANGE_HISTORY_KEY)
}

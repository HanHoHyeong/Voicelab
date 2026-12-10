import { describe, expect, it } from 'vitest'
import type { VocalRange } from '../../core/types'
import { keyChangeText, keyLabel, songTimeText, spanText } from './format'
import { appendRangeHistory, clearRangeHistory, loadRangeHistory, RANGE_HISTORY_KEY } from './history'
import { mockLimitsFromParams, readUrlParams } from './pitchInput'

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

function range(lowMidi: number, highMidi: number, measuredAt: string, falsettoHighMidi?: number): VocalRange {
  return { lowMidi, highMidi, measuredAt, ...(falsettoHighMidi !== undefined ? { falsettoHighMidi } : {}) }
}

describe('음역 변화 기록', () => {
  it('측정할 때마다 오래된 것부터 차례로 쌓인다', () => {
    const store = memoryStore()
    expect(loadRangeHistory(store)).toEqual([])
    appendRangeHistory(range(45, 64, '2026-12-03T01:00:00.000Z'), 'test', store)
    const entries = appendRangeHistory(range(44, 65, '2026-12-10T01:00:00.000Z', 71), 'adjusted', store)
    expect(entries).toEqual([
      { measuredAt: '2026-12-03T01:00:00.000Z', lowMidi: 45, highMidi: 64, source: 'test' },
      { measuredAt: '2026-12-10T01:00:00.000Z', lowMidi: 44, highMidi: 65, falsettoHighMidi: 71, source: 'adjusted' },
    ])
    expect(loadRangeHistory(store)).toEqual(entries)
  })

  it('저장 형태는 { version: 1, entries: [...] }', () => {
    const store = memoryStore()
    appendRangeHistory(range(45, 64, '2026-12-03T01:00:00.000Z'), 'manual', store)
    expect(JSON.parse(store.data.get(RANGE_HISTORY_KEY)!)).toEqual({
      version: 1,
      entries: [{ measuredAt: '2026-12-03T01:00:00.000Z', lowMidi: 45, highMidi: 64, source: 'manual' }],
    })
  })

  it('깨진 값이나 형태가 다른 항목은 버린다', () => {
    expect(loadRangeHistory(memoryStore({ [RANGE_HISTORY_KEY]: '{깨짐' }))).toEqual([])
    expect(loadRangeHistory(memoryStore({ [RANGE_HISTORY_KEY]: '{"version":1}' }))).toEqual([])
    const mixed = JSON.stringify({
      version: 1,
      entries: [{ measuredAt: 'x', lowMidi: 45, highMidi: 64, source: 'test' }, { lowMidi: 1 }, null],
    })
    expect(loadRangeHistory(memoryStore({ [RANGE_HISTORY_KEY]: mixed }))).toHaveLength(1)
    expect(loadRangeHistory(null)).toEqual([])
  })

  it('최근 200건만 남긴다', () => {
    const store = memoryStore()
    for (let i = 0; i < 205; i++) appendRangeHistory(range(45, 64 + (i % 3), `2026-12-03T00:00:${String(i).padStart(3, '0')}Z`), 'test', store)
    const entries = loadRangeHistory(store)
    expect(entries).toHaveLength(200)
    expect(entries[0].measuredAt).toContain(':005Z')
  })

  it('지울 수 있다', () => {
    const store = memoryStore()
    appendRangeHistory(range(45, 64, '2026-12-03T01:00:00.000Z'), 'test', store)
    clearRangeHistory(store)
    expect(loadRangeHistory(store)).toEqual([])
  })
})

describe('주소에서 가짜 목소리 설정 읽기', () => {
  it('해시 경로 뒤의 pitch=mock을 알아본다', () => {
    expect(mockLimitsFromParams(readUrlParams('', '#/range'))).toBeNull()
    expect(mockLimitsFromParams(readUrlParams('', '#/range?pitch=mic'))).toBeNull()
    expect(mockLimitsFromParams(readUrlParams('', '#/range?pitch=mock'))).toEqual({ lowMidi: 45, highMidi: 64, falsettoHighMidi: 71 })
    expect(mockLimitsFromParams(readUrlParams('?pitch=mock', '#/range'))).not.toBeNull()
  })

  it('가짜 목소리의 한계를 바꿀 수 있고, 잘못된 값은 기본값으로 둔다', () => {
    expect(mockLimitsFromParams(readUrlParams('', '#/range?pitch=mock&low=50&high=60&falsetto=66'))).toEqual({
      lowMidi: 50,
      highMidi: 60,
      falsettoHighMidi: 66,
    })
    expect(mockLimitsFromParams(readUrlParams('', '#/range?pitch=mock&low=abc&high='))).toEqual({
      lowMidi: 45,
      highMidi: 64,
      falsettoHighMidi: 71,
    })
  })
})

describe('표기', () => {
  it('키와 음역 폭, 시간을 화면 문구로 바꾼다', () => {
    expect([keyLabel(0), keyLabel(2), keyLabel(-3)]).toEqual(['원키', '+2', '−3'])
    expect([keyChangeText(0), keyChangeText(2), keyChangeText(-3)]).toEqual(['원키 그대로', '2키 올림', '3키 낮춤'])
    expect([spanText(45, 64), spanText(48, 60), spanText(60, 65), spanText(48, 72)]).toEqual([
      '1옥타브 7반음',
      '1옥타브',
      '5반음',
      '2옥타브',
    ])
    expect([songTimeText(0), songTimeText(42.9), songTimeText(125)]).toEqual(['0:00', '0:42', '2:05'])
  })
})

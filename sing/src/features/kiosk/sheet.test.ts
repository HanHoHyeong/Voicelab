import { describe, expect, it } from 'vitest'
import type { Song } from '../../core/types'
import { demoSong } from '../../data/demoSong'
import { expressionMarks, registerMarks, tipsFor, type SheetData } from './sheet'

const notes = [
  { start: 0, duration: 0.5, midi: 60, lyric: '왜' },
  { start: 0.5, duration: 0.5, midi: 62, lyric: '이' },
  { start: 1, duration: 0.3, midi: 64 },
  { start: 1.3, duration: 0.8, midi: 72, lyric: '별', register: 'falsetto' as const },
]
const sheet: SheetData = {
  events: [
    { type: 'pron', i0: 1, i1: 2, value: '벼리', src: 'ref' },
    { type: 'accent', i0: 0, i1: 0, value: '또렷하게', src: 'ref' },
    { type: 'breath', i0: 1, i1: 1, value: null, src: 'auto' },
    { type: 'cresc', i0: 0, i1: 2, value: null, src: 'rep' },
    { type: 'pressure', i0: 2, i1: 2, value: 50, src: 'ref' },
  ],
  tips: [{ i0: 1, value: '흘리지 말기', src: 'ref' }],
  intensity: [20, 0, 90],
  pron: ['왜', '이', '별'],
}
const song = { ...demoSong, notes, sheet } as Song

describe('가사지 표현 층', () => {
  it('음절 번호대로 세기·발음·강조·숨·호흡을 붙인다', () => {
    const marks = expressionMarks(song)
    expect(marks).toHaveLength(3)
    expect(marks[2].strength).toBeGreaterThan(marks[0].strength)
    expect(marks[1].strength).toBe(0)
    expect(marks[1].pron).toEqual({ text: '벼리', coach: true })
    expect(marks[0].accent).toBe(true)
    expect(marks[0].chips.map((chip) => chip.text)).toContain('또렷하게')
    expect(marks[1].breathAfter).toBe(true)
    expect(marks[2].chips.map((chip) => chip.text)).toContain('호흡 50%')
    expect(marks[1].spans[0]).toMatchObject({ kind: 'cresc', first: false, last: false, coach: false })
    expect(marks[2].spans[0]).toMatchObject({ kind: 'cresc', last: true })
  })

  it('가성은 음표 표기를 음절로 옮기고, 메모는 음절 범위로 고른다', () => {
    expect(registerMarks(song).map((r) => r.falsetto)).toEqual([false, false, true])
    expect(tipsFor(song, 0, 1)).toEqual([{ value: '흘리지 말기', coach: true }])
    expect(tipsFor(song, 2, 2)).toEqual([])
  })
})

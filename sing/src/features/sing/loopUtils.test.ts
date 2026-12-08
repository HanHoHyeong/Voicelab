import { describe, expect, it } from 'vitest'
import type { Song } from '../../core/types'
import { demoSong } from '../../data/demoSong'
import { loopLabel, phrasesWithin } from './loopUtils'

describe('loopLabel', () => {
  it('names a range after the section whose phrases it covers exactly', () => {
    for (const section of demoSong.sections) {
      const range = phrasesWithin(demoSong, section.start, section.end)
      if (range) expect(loopLabel(demoSong, range[0], range[1])).toBe(section.label)
    }
  })

  it('still finds the section when it ends at the next section rather than at its last phrase', () => {
    // 실제 녹음 곡처럼 구간 끝(다음 구간 시작)과 마지막 소절 끝 사이에 틈이 있는 곡
    const song: Song = {
      ...demoSong,
      phrases: [
        { id: 'a', start: 2, end: 5, text: '' },
        { id: 'b', start: 6, end: 9, text: '' },
        { id: 'c', start: 10, end: 13, text: '' },
      ],
      sections: [
        { id: 'intro', label: '전주', type: 'intro', start: 0, end: 2 },
        { id: 'verse', label: '1절', type: 'verse', start: 2, end: 10 },
        { id: 'chorus', label: '후렴', type: 'chorus', start: 10, end: 14 },
      ],
    }
    expect(loopLabel(song, 0, 1)).toBe('1절')
    expect(loopLabel(song, 2, 2)).toBe('후렴')
    expect(loopLabel(song, 1, 2)).toBe('소절 2~3')
    expect(loopLabel(song, 0, 0)).toBe('소절 1')
  })
})

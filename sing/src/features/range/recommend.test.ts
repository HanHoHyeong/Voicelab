import { describe, expect, it } from 'vitest'
import type { Register, Song, VocalRange } from '../../core/types'
import { demoSong } from '../../data/demoSong'
import {
  analyzeSong,
  evaluateKey,
  findHighPassages,
  keyFitTable,
  MAX_SHIFT,
  MIN_SHIFT,
  recommendKey,
  weightedPitchPercentile,
} from './recommend'

type NoteSpec = [midi: number, duration?: number, register?: Register]

/** 노트를 1초 간격으로 늘어놓은 시험용 곡 */
function makeSong(specs: NoteSpec[]): Song {
  return {
    id: 'test',
    title: '시험 곡',
    artist: '시험',
    bpm: 60,
    beatsPerBar: 4,
    duration: specs.length * 4,
    notes: specs.map(([midi, duration = 1, register], index) => ({
      start: index * 4,
      duration,
      midi,
      ...(register ? { register } : {}),
    })),
    phrases: [],
    sections: [],
  }
}

function range(lowMidi: number, highMidi: number, falsettoHighMidi?: number): VocalRange {
  return { lowMidi, highMidi, ...(falsettoHighMidi !== undefined ? { falsettoHighMidi } : {}), measuredAt: '2026-12-03T00:00:00.000Z' }
}

/** 음역 55~74(G3~D5)인 곡 */
const wideSong = makeSong([[55], [62], [67], [74]])

describe('recommendKey', () => {
  it('곡 음역과 내 음역이 정확히 같으면 원키', () => {
    const result = recommendKey(wideSong, range(55, 74))
    expect(result).toMatchObject({ semitones: 0, songLowMidi: 55, songHighMidi: 74, overflowLow: 0, overflowHigh: 0 })
    expect(result.reason).toContain('원키')
  })

  it('원키로 들어오면 여유가 한쪽에 치우쳐도 옮기지 않는다', () => {
    expect(recommendKey(makeSong([[60], [67]]), range(60, 80)).semitones).toBe(0)
  })

  it('들어오는 키가 여럿이면 원키에 가장 가까운 것을 고른다', () => {
    // 곡 60~67, 음역 62~75 → +2~+8이 모두 들어오고 그중 +2가 가장 가깝다.
    expect(recommendKey(makeSong([[60], [67]]), range(62, 75))).toMatchObject({ semitones: 2, overflowLow: 0, overflowHigh: 0 })
    // 곡 55~74, 음역 40~69 → −5~−15가 들어오고 범위 안에서는 −5가 가장 가깝다.
    expect(recommendKey(wideSong, range(40, 69))).toMatchObject({ semitones: -5, overflowLow: 0, overflowHigh: 0 })
  })

  it('최고음이 높으면 그만큼 낮추고 이유를 한 줄로 알려준다', () => {
    const result = recommendKey(wideSong, range(50, 69))
    expect(result.semitones).toBe(-5)
    expect(result.reason).toBe('최고음(D5)이 편한 음역보다 5반음 높아 5키 낮춤을 추천해요.')
  })

  it('최저음이 낮으면 올린다', () => {
    const result = recommendKey(wideSong, range(57, 80))
    expect(result.semitones).toBe(2)
    expect(result.reason).toBe('최저음(G3)이 편한 음역보다 2반음 낮아 2키 올림을 추천해요.')
  })

  it('−6과 +6 경계에서 딱 맞는 경우', () => {
    expect(recommendKey(wideSong, range(49, 68))).toMatchObject({ semitones: MIN_SHIFT, overflowLow: 0, overflowHigh: 0 })
    expect(recommendKey(wideSong, range(61, 80))).toMatchObject({ semitones: MAX_SHIFT, overflowLow: 0, overflowHigh: 0 })
  })

  it('필요한 변경량이 범위를 넘으면 −6/+6에서 멈추고 남는 초과를 알려준다', () => {
    const lowered = recommendKey(wideSong, range(40, 67))
    expect(lowered).toMatchObject({ semitones: -6, overflowLow: 0, overflowHigh: 1 })
    expect(lowered.reason).toContain('6키 낮춤')
    expect(lowered.reason).toContain('1반음 높게 남아요')

    const raised = recommendKey(wideSong, range(63, 90))
    expect(raised).toMatchObject({ semitones: 6, overflowLow: 2, overflowHigh: 0 })
    expect(raised.reason).toContain('2반음 낮게 남아요')
  })

  it('음역이 곡보다 좁으면 초과를 나누되 고음 쪽 초과를 더 줄인다', () => {
    // 곡 폭 19반음, 음역 폭 15반음 → 어떤 키로도 4반음이 남는다.
    const result = recommendKey(wideSong, range(57, 72))
    expect(result.semitones).toBe(-1)
    expect(result.overflowHigh).toBe(1)
    expect(result.overflowLow).toBe(3)
    expect(result.overflowHigh).toBeLessThan(result.overflowLow)
    expect(result.reason).toContain('최고음은 1반음 높고 최저음은 3반음 낮게')
  })

  it('남는 초과가 1반음뿐이면 저음 쪽으로 넘긴다', () => {
    expect(recommendKey(wideSong, range(55, 73))).toMatchObject({ semitones: -1, overflowLow: 1, overflowHigh: 0 })
  })

  it('가성 최고음이 있으면 가성·두성 표기 노트는 그 한도로 판단한다', () => {
    const song = makeSong([
      [55, 1, 'chest'],
      [67, 1, 'mix'],
      [72, 1, 'head'],
      [74, 1, 'falsetto'],
    ])
    // 진성만 보면 74가 64보다 10반음 높아 −6에서도 4반음이 남는다.
    expect(recommendKey(song, range(45, 64))).toMatchObject({ semitones: -6, overflowHigh: 4 })
    // 가성 한도 74가 있으면 진성 구간 최고음 67만 64 안으로 내리면 된다.
    const withFalsetto = recommendKey(song, range(45, 64, 74))
    expect(withFalsetto).toMatchObject({ semitones: -3, overflowLow: 0, overflowHigh: 0 })
    expect(withFalsetto.reason).toContain('진성으로 부를 최고음(G4)')
  })

  it('가성 구간이 가성 한도를 넘으면 그 때문에 낮춘다', () => {
    const song = makeSong([
      [55, 1, 'chest'],
      [67, 1, 'mix'],
      [74, 1, 'falsetto'],
    ])
    const result = recommendKey(song, range(45, 69, 72))
    expect(result.semitones).toBe(-2)
    expect(result.reason).toContain('가성으로 부를 최고음(D5)')
  })

  it('발성 표기가 없는 노트는 가성 최고음이 있어도 진성 한도로 본다', () => {
    expect(recommendKey(wideSong, range(45, 69, 80)).semitones).toBe(-5)
  })

  it('더미 곡: 진성 A2~E4, 가성 B4인 사람에게 5키 낮춤', () => {
    expect(recommendKey(demoSong, range(45, 64, 71))).toMatchObject({ semitones: -5, overflowLow: 0, overflowHigh: 0 })
  })

  it('노트가 없는 곡은 원키', () => {
    expect(recommendKey(makeSong([]), range(50, 60))).toMatchObject({ semitones: 0, overflowLow: 0, overflowHigh: 0 })
  })
})

describe('keyFitTable', () => {
  it('−6부터 +6까지 13개 키를 차례로 담는다', () => {
    const table = keyFitTable(wideSong, range(50, 69))
    expect(table.map((fit) => fit.semitones)).toEqual([-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6])
    expect(table.find((fit) => fit.semitones === -5)).toMatchObject({ lowMidi: 50, highMidi: 69, fits: true, cost: 0, inRangeRatio: 1 })
    expect(table.find((fit) => fit.semitones === 0)).toMatchObject({ overflowLow: 0, overflowHigh: 5, fits: false })
  })

  it('들어오는 키는 기준값이 0이고, 벗어날수록 커진다', () => {
    const table = keyFitTable(wideSong, range(50, 69))
    for (const fit of table) {
      expect(fit.fits).toBe(fit.cost === 0)
      expect(fit.inRangeRatio).toBeGreaterThanOrEqual(0)
      expect(fit.inRangeRatio).toBeLessThanOrEqual(1)
    }
    const costs = table.filter((fit) => fit.semitones >= -5).map((fit) => fit.cost)
    expect(costs).toEqual([...costs].sort((a, b) => a - b))
  })

  it('적합도는 노트 길이를 가중한 시간 비율이다', () => {
    const song = makeSong([
      [60, 1],
      [72, 3],
    ])
    expect(evaluateKey(song, range(55, 65), 0).inRangeRatio).toBeCloseTo(0.25)
    expect(evaluateKey(song, range(55, 65), -6).inRangeRatio).toBe(0)
    expect(evaluateKey(song, range(48, 66), -6).inRangeRatio).toBe(1)
  })

  it('같은 초과라면 고음 초과의 기준값이 더 크다', () => {
    const song = makeSong([[60], [70]])
    const highOver = evaluateKey(song, range(60, 68), 0)
    const lowOver = evaluateKey(song, range(62, 70), 0)
    expect(highOver.overflowHigh).toBe(2)
    expect(lowOver.overflowLow).toBe(2)
    expect(highOver.cost).toBeGreaterThan(lowOver.cost)
  })
})

describe('곡 분석', () => {
  it('주 음역대는 노트 길이를 가중해서 구한다', () => {
    // 잠깐 스치는 최저·최고음은 주 음역대에 들어가지 않는다.
    const song = makeSong([
      [50, 0.5],
      [60, 9],
      [72, 0.5],
    ])
    expect(weightedPitchPercentile(song.notes, 0.5)).toBe(60)
    expect(analyzeSong(song)).toMatchObject({ lowMidi: 50, highMidi: 72, tessituraLowMidi: 60, tessituraHighMidi: 60, medianMidi: 60 })
  })

  it('길이가 같으면 분위수가 음 순서대로 나온다', () => {
    const song = makeSong([[50], [55], [60], [65], [70]])
    expect(weightedPitchPercentile(song.notes, 0)).toBe(50)
    expect(weightedPitchPercentile(song.notes, 0.5)).toBe(60)
    expect(weightedPitchPercentile(song.notes, 1)).toBe(70)
    expect(weightedPitchPercentile([], 0.5)).toBeNaN()
  })

  it('더미 곡의 고음 구간을 소절 단위로 찾는다', () => {
    const analysis = analyzeSong(demoSong)!
    expect(analysis).toMatchObject({ lowMidi: 55, highMidi: 74, highThresholdMidi: 71 })
    expect(analysis.tessituraLowMidi).toBeGreaterThanOrEqual(55)
    expect(analysis.tessituraLowMidi).toBeLessThanOrEqual(analysis.medianMidi)
    expect(analysis.medianMidi).toBeLessThanOrEqual(analysis.tessituraHighMidi)
    expect(analysis.tessituraHighMidi).toBeLessThan(74)
    expect(analysis.highPassages.map((p) => p.phraseId)).toEqual(['chorus-1', 'chorus-3', 'chorus-4'])
    expect(analysis.highPassages.map((p) => p.peakMidi)).toEqual([72, 74, 71])
    for (const passage of analysis.highPassages) {
      expect(passage.end).toBeGreaterThan(passage.start)
      expect(passage.highDuration).toBeLessThanOrEqual(passage.end - passage.start + 1e-9)
      expect(passage.text).toBeTruthy()
    }
  })

  it('기준음을 바꾸면 고음 구간이 달라지고, 소절 밖 노트도 묶는다', () => {
    const song = makeSong([[60], [70], [72], [60], [71]])
    expect(findHighPassages(song, 70)).toEqual([{ start: 4, end: 17, peakMidi: 72, highDuration: 3 }])
    expect(findHighPassages(song, 72)).toEqual([{ start: 8, end: 9, peakMidi: 72, highDuration: 1 }])
    expect(findHighPassages(song, 80)).toEqual([])
    expect(analyzeSong(makeSong([]))).toBeNull()
  })
})

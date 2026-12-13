import type { PitchSource } from '../../core/contracts'
import { createEngine } from '../../core/engine'
import { demoSong } from '../../data/demoSong'
import { DEFAULT_MOCK_LIMITS, MockRangePitchSource } from './mockRangePitchSource'
import type { MockSingerLimits } from './mockRangePitchSource'
import type { ReferenceTone } from './referenceTone'

/**
 * 음역 테스트가 쓸 마이크 입력을 고른다. 화면은 여기서 받은 PitchSource의 subscribe에만 의존한다.
 * 기본은 엔진의 마이크 소스이고, URL에 pitch=mock이 있으면 테스트용 가짜 목소리를 쓴다.
 * 가짜 목소리의 한계는 low, high, falsetto(MIDI 번호)로 바꿀 수 있다. 예: #/range?pitch=mock&low=45&high=64&falsetto=71
 */

export interface RangePitchInput {
  source: PitchSource
  /** 테스트용 가짜 목소리인지 */
  mock: boolean
  dispose(): void
}

/** 주소의 ?뒤와 #/경로?뒤 양쪽에서 값을 읽는다(이 앱은 해시 라우팅이라 보통 해시 쪽에 붙는다). */
export function readUrlParams(search: string, hash: string): URLSearchParams {
  const params = new URLSearchParams(search)
  const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : ''
  for (const [key, value] of new URLSearchParams(hashQuery)) params.set(key, value)
  return params
}

function midiParam(params: URLSearchParams, key: string, fallback: number): number {
  const raw = params.get(key)
  const value = raw === null || raw === '' ? Number.NaN : Number(raw)
  return Number.isFinite(value) ? value : fallback
}

export function mockLimitsFromParams(params: URLSearchParams): MockSingerLimits | null {
  if (params.get('pitch') !== 'mock') return null
  return {
    lowMidi: midiParam(params, 'low', DEFAULT_MOCK_LIMITS.lowMidi),
    highMidi: midiParam(params, 'high', DEFAULT_MOCK_LIMITS.highMidi),
    falsettoHighMidi: midiParam(params, 'falsetto', DEFAULT_MOCK_LIMITS.falsettoHighMidi),
  }
}

/** 현재 해시에 붙은 쿼리(?pitch=mock 등)를 다른 화면으로 갈 때 그대로 넘기기 위한 문자열 */
export function currentHashQuery(): string {
  const hash = window.location.hash
  return hash.includes('?') ? hash.slice(hash.indexOf('?')) : ''
}

export function createRangePitchInput(tone: ReferenceTone): RangePitchInput {
  const limits = mockLimitsFromParams(readUrlParams(window.location.search, window.location.hash))
  if (limits) {
    const source = new MockRangePitchSource(tone, limits)
    return { source, mock: true, dispose: () => source.stop() }
  }
  const engine = createEngine(demoSong)
  return { source: engine.pitch, mock: false, dispose: () => engine.dispose() }
}

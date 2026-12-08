import { acquireAudioContext, hasWebAudio, releaseAudioContext } from '../audio/audioContext'
import { MicPitchSource } from '../audio/micPitchSource'
import { recordingStreamOf } from '../audio/recordingBus'
import { WebAudioTransport } from '../audio/webAudioTransport'
import type { Engine, EngineOptions, PitchSource, Transport } from './contracts'
import { MockPitchSource } from './mock/mockPitchSource'
import { MockTransport } from './mock/mockTransport'
import type { Song } from './types'

/** 주소의 ?name=value 값. 해시 라우팅을 쓰므로 `?pitch=mock#/sing`과 `#/sing?pitch=mock` 둘 다 읽는다. */
function urlParam(name: string): string | null {
  if (typeof window === 'undefined') return null
  const hashQuery = window.location.hash.split('?')[1] ?? ''
  return new URLSearchParams(window.location.search).get(name) ?? new URLSearchParams(hashQuery).get(name)
}

/**
 * 화면 코드가 엔진을 얻는 유일한 입구.
 * - 기본: Web Audio Transport(src/audio) + 마이크 피치 검출
 * - `options.pitch === 'mock'` 또는 주소에 `pitch=mock`: 실제 Transport + 멜로디를 따라 부르는 가짜 목소리
 * - 주소에 `engine=mock`, 또는 Web Audio가 없는 환경(단위 테스트): 소리 없는 목 Transport + 가짜 목소리
 */
export function createEngine(song: Song, options: EngineOptions = {}): Engine {
  let transport: Transport
  let pitch: PitchSource
  const silent = urlParam('engine') === 'mock' || !hasWebAudio()
  /** 녹화 트랙을 내주는 동안 붙잡아 두는 컨텍스트. 재생·마이크와 같은 컨텍스트다. */
  let recordingContext: AudioContext | null = null
  if (silent) {
    transport = new MockTransport(song)
    pitch = new MockPitchSource(song, transport)
  } else {
    transport = new WebAudioTransport(song)
    pitch =
      options.pitch === 'mock' || urlParam('pitch') === 'mock'
        ? new MockPitchSource(song, transport)
        : new MicPitchSource(transport)
  }
  return {
    transport,
    pitch,
    recordingAudio() {
      if (silent) return null
      recordingContext ??= acquireAudioContext()
      return recordingStreamOf(recordingContext)
    },
    dispose() {
      pitch.stop()
      transport.dispose()
      if (recordingContext) releaseAudioContext(recordingContext)
      recordingContext = null
    },
  }
}

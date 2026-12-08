import { describe, expect, it } from 'vitest'
import { createEngine } from '../core/engine'
import { demoSong } from '../data/demoSong'
import { MicError, toMicError } from './micInput'

describe('createEngine', () => {
  it('falls back to the silent mock engine where Web Audio is missing (unit tests)', async () => {
    // 이 테스트 환경(node)에는 AudioContext가 없다. 엔진 모듈을 import하는 것만으로 실패해서도 안 된다.
    expect(typeof AudioContext).toBe('undefined')
    const engine = createEngine(demoSong)
    expect(engine.pitch.kind).toBe('mock')
    expect(engine.transport.duration).toBe(demoSong.duration)
    await engine.transport.play()
    expect(engine.transport.state).toBe('playing')
    engine.dispose()
  })
})

describe('MicError', () => {
  it('maps getUserMedia failures to codes a screen can branch on', () => {
    const named = (name: string) => Object.assign(new Error('x'), { name })
    expect(toMicError(named('NotAllowedError')).code).toBe('permission-denied')
    expect(toMicError(named('NotFoundError')).code).toBe('no-device')
    expect(toMicError(named('NotReadableError')).code).toBe('device-busy')
    expect(toMicError(new Error('?')).code).toBe('unknown')
    const error = toMicError(named('NotAllowedError'))
    expect(error).toBeInstanceOf(MicError)
    expect(error.message).toContain('마이크')
    expect(toMicError(error)).toBe(error)
  })
})

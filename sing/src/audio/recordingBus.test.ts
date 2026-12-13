import { describe, expect, it } from 'vitest'
import { DEFAULT_INPUT_LATENCY_MS } from './latency'
import { backingDelaySeconds, connectToRecording, recordingStreamOf } from './recordingBus'

/** 연결만 기록하는 가짜 오디오 노드 */
class FakeNode {
  readonly name: string
  readonly outputs = new Set<FakeNode>()
  readonly gain = { value: 1 }
  readonly delayTime = { value: 0 }
  readonly stream = { id: 'recording' }

  constructor(name: string) {
    this.name = name
  }

  connect(target: FakeNode) {
    this.outputs.add(target)
  }

  disconnect(target?: FakeNode) {
    if (target) this.outputs.delete(target)
    else this.outputs.clear()
  }
}

function fakeContext(latency = { baseLatency: 0.01, outputLatency: 0.03 }) {
  const destination = new FakeNode('destination')
  const delay = new FakeNode('delay')
  const context = {
    ...latency,
    createMediaStreamDestination: () => destination,
    createGain: () => new FakeNode('gain'),
    createDelay: () => delay,
  }
  return { context: context as unknown as AudioContext, destination, delay }
}

/** from에서 연결을 따라가 to에 닿는 길에 놓인 노드 이름들. 닿지 않으면 null. */
function pathTo(from: FakeNode, to: FakeNode, seen: string[] = []): string[] | null {
  for (const next of from.outputs) {
    if (next === to) return seen
    const path = pathTo(next, to, [...seen, next.name])
    if (path) return path
  }
  return null
}

describe('backingDelaySeconds', () => {
  it('출력 지연과 입력 지연을 더한 만큼 반주를 늦춘다', () => {
    expect(backingDelaySeconds(0.03, 40)).toBeCloseTo(0.07)
  })

  it('음수나 지나치게 큰 값은 0~1초로 자른다', () => {
    expect(backingDelaySeconds(0, -100)).toBe(0)
    expect(backingDelaySeconds(0.9, 400)).toBe(1)
    expect(backingDelaySeconds(Number.NaN, 40)).toBe(0)
  })
})

describe('녹화 믹스', () => {
  it('반주는 늦춰서, 마이크는 그대로 녹화 트랙에 섞는다', () => {
    const { context, destination, delay } = fakeContext()
    const backing = new FakeNode('backing')
    const mic = new FakeNode('mic')
    connectToRecording(context, backing as unknown as AudioNode, 'backing')
    connectToRecording(context, mic as unknown as AudioNode, 'mic')

    expect(pathTo(backing, destination)).toEqual(['gain', 'delay'])
    expect(pathTo(mic, destination)).toEqual(['gain'])

    expect(recordingStreamOf(context)).toBe(destination.stream)
    expect(delay.delayTime.value).toBeCloseTo(0.04 + DEFAULT_INPUT_LATENCY_MS / 1000)
  })

  it('같은 컨텍스트에서는 트랙 하나를 같이 쓰고, 연결을 끊으면 그 소리만 빠진다', () => {
    const { context, destination } = fakeContext()
    const backing = new FakeNode('backing')
    const mic = new FakeNode('mic')
    const detachBacking = connectToRecording(context, backing as unknown as AudioNode, 'backing')
    connectToRecording(context, mic as unknown as AudioNode, 'mic')
    expect(recordingStreamOf(context)).toBe(recordingStreamOf(context))

    detachBacking()
    expect(pathTo(backing, destination)).toBeNull()
    expect(pathTo(mic, destination)).not.toBeNull()
  })
})

/**
 * 엔진 전체가 함께 쓰는 AudioContext. 재생과 마이크가 같은 시계를 써야 지연 보정이 맞고,
 * 브라우저가 허용하는 컨텍스트 수도 적어서 하나만 만든다.
 * 쓰는 쪽이 acquire/release로 수를 세고, 아무도 쓰지 않으면 닫는다.
 */

let shared: AudioContext | null = null
let users = 0
const workletModules = new WeakMap<BaseAudioContext, Map<string, Promise<void>>>()

export function hasWebAudio(): boolean {
  return typeof AudioContext !== 'undefined'
}

/** 사용자 제스처 뒤(재생 버튼, 마이크 시작)에 불러야 소리가 난다. */
export function acquireAudioContext(): AudioContext {
  shared ??= new AudioContext({ latencyHint: 'interactive' })
  users += 1
  return shared
}

export function releaseAudioContext(context: AudioContext): void {
  if (context !== shared) return
  users = Math.max(0, users - 1)
  if (users > 0) return
  shared = null
  void context.close().catch(() => {})
}

/** 컨텍스트를 running 상태로 만든다. 사용자 조작이 없어 시작되지 않으면 에러로 알린다. */
export async function resumeAudioContext(context: AudioContext, timeoutMs = 3000): Promise<void> {
  if (context.state === 'running') return
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('오디오를 시작하지 못했습니다. 화면을 한 번 누른 뒤 다시 재생해 주세요.')),
      timeoutMs,
    )
  })
  try {
    await Promise.race([context.resume(), timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** 예약한 소리가 실제로 스피커에서 나올 때까지의 지연(초). 브라우저가 알려 주지 않으면 0. */
export function outputLatencyOf(context: AudioContext): number {
  const base = Number.isFinite(context.baseLatency) ? context.baseLatency : 0
  const output = Number.isFinite(context.outputLatency) ? context.outputLatency : 0
  return Math.max(0, Math.min(base + output, 1))
}

/** AudioWorklet 모듈을 컨텍스트마다 한 번만 등록한다. */
export function ensureWorkletModule(context: BaseAudioContext, url: string): Promise<void> {
  let modules = workletModules.get(context)
  if (!modules) {
    modules = new Map()
    workletModules.set(context, modules)
  }
  let pending = modules.get(url)
  if (!pending) {
    pending = context.audioWorklet.addModule(url)
    pending.catch(() => modules.delete(url))
    modules.set(url, pending)
  }
  return pending
}

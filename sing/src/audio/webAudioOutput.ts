import type { Song } from '../core/types'
import {
  buildScore,
  countInClicksIn,
  hatsIn,
  voicesSoundingAt,
  voicesStartingIn,
  type Score,
  type VoiceEvent,
} from './accompaniment'
import { acquireAudioContext, outputLatencyOf, releaseAudioContext, resumeAudioContext } from './audioContext'
import { SmoothClock } from './clock'
import { connectToRecording } from './recordingBus'
import { FilePlayer, SOUNDTOUCH_LATENCY, loadAudioBuffer, loadSoundTouch, type SoundTouchNodeClass } from './filePlayer'
import type { ScheduleContext, TransportOutput } from './songTransport'
import { createNoiseBuffer, playClick, playHat, startVoice, type Voice } from './synth'
import type { PlanWindow } from './timeline'

/**
 * Web Audio로 소리를 내는 TransportOutput.
 * - 반주: song.audio.backingUrl이 있으면 그 파일, 없으면 song.chords로 합성(패드·베이스·하이햇)
 * - 가이드 멜로디: song.audio.guideUrl이 있으면 그 파일, 없으면 song.notes로 합성
 * - 카운트인 클릭: 반주·가이드 음량과 무관하게 항상 들린다
 */

/** 재생을 누른 뒤 첫 소리까지의 여유(초). 스케줄러가 한 번 돌 시간을 준다. */
const START_DELAY = 0.06
/** 미리 예약해 두는 길이(초). 속도·키 변경은 이만큼 뒤에 적용된다. */
const LOOKAHEAD = 0.12
/** 탭이 가려지면 타이머가 1초 간격으로 느려지므로 그동안은 넉넉히 예약한다. */
const HIDDEN_LOOKAHEAD = 1.5
/** 멈출 때 소리를 줄이는 시간(초) */
const FLUSH_FADE = 0.015
/** 출력 지연 추정값이 바뀔 때 따라가는 속도(초/초). 한 번에 바꾸면 위치가 튄다. */
const LATENCY_SLEW_PER_SECOND = 0.02
/** 하이햇 꼬리 길이(초). 구간 끝을 넘기는 하이햇은 치지 않는다. */
const HAT_TAIL = 0.04

type Bus = 'backing' | 'guide' | 'click'

interface Graph {
  buses: Record<Bus, GainNode>
  master: GainNode
  limiter: DynamicsCompressorNode
  analyser: AnalyserNode
  noise: AudioBuffer
  meter: Float32Array<ArrayBuffer>
}

interface ActiveVoice {
  voice: Voice
  end: number
}

interface Run {
  buses: Record<Bus, GainNode>
  voices: Map<string, ActiveVoice>
  backingFile: FilePlayer | null
  guideFile: FilePlayer | null
  /** 예약이 밀려 소리를 건너뛴 뒤라, 다음 창에서 울리던 음을 다시 이어 붙여야 한다 */
  resync: boolean
}

interface Files {
  NodeClass: SoundTouchNodeClass
  backing: AudioBuffer | null
  guide: AudioBuffer | null
}

function wallSeconds(): number {
  return performance.now() / 1000
}

export class WebAudioOutput implements TransportOutput {
  private readonly score: Score
  private readonly backingUrl: string | null
  private readonly guideUrl: string | null
  private context: AudioContext | null = null
  private graph: Graph | null = null
  private run: Run | null = null
  private files: Files | null = null
  private clock: SmoothClock | null = null
  private readonly volumes: Record<'backing' | 'guide', number> = { backing: 0.8, guide: 0.7 }
  private currentLatency = 0
  private latencyReadAt = 0
  /** 이 오디오 시각까지는 아직 아무 소리도 들리지 않았으므로 출력 지연 값을 곧바로 바꿔도 된다 */
  private latencySettledAt = 0
  private interruptHandler: (() => void) | null = null
  private readonly onStateChange = () => {
    if (this.context && this.context.state !== 'running' && this.run) this.interruptHandler?.()
  }

  constructor(song: Song) {
    this.score = buildScore(song)
    this.backingUrl = song.audio?.backingUrl ?? null
    this.guideUrl = song.audio?.guideUrl ?? null
    // 내려받기와 디코딩은 재생 버튼을 누르기 전에 미리 시작해 둔다
    for (const url of [this.backingUrl, this.guideUrl]) {
      if (url && typeof OfflineAudioContext !== 'undefined') void loadAudioBuffer(url).catch(() => {})
    }
  }

  private get usesFiles(): boolean {
    return this.backingUrl !== null || this.guideUrl !== null
  }

  get startDelay(): number {
    return this.usesFiles ? START_DELAY + SOUNDTOUCH_LATENCY : START_DELAY
  }

  get lookahead(): number {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return HIDDEN_LOOKAHEAD
    return this.usesFiles ? LOOKAHEAD + SOUNDTOUCH_LATENCY : LOOKAHEAD
  }

  async prepare(): Promise<void> {
    if (!this.context) {
      this.context = acquireAudioContext()
      this.context.addEventListener('statechange', this.onStateChange)
      this.graph = this.buildGraph(this.context)
      this.clock = new SmoothClock(() => this.context?.currentTime ?? 0, wallSeconds)
    }
    const context = this.context
    await resumeAudioContext(context)
    if (this.usesFiles && !this.files) {
      const [NodeClass, backing, guide] = await Promise.all([
        loadSoundTouch(context),
        this.backingUrl ? loadAudioBuffer(this.backingUrl) : null,
        this.guideUrl ? loadAudioBuffer(this.guideUrl) : null,
      ])
      this.files = { NodeClass, backing, guide }
    }
    this.clock?.reset()
    this.currentLatency = outputLatencyOf(context)
    this.latencyReadAt = wallSeconds()
  }

  scheduleTime(): number {
    return this.context?.currentTime ?? 0
  }

  heardTime(): number {
    return (this.clock?.read() ?? 0) - this.latency()
  }

  latency(): number {
    if (!this.context) return 0
    const wall = wallSeconds()
    const maxStep = Math.max(0, wall - this.latencyReadAt) * LATENCY_SLEW_PER_SECOND
    this.latencyReadAt = wall
    const target = outputLatencyOf(this.context)
    if (this.context.currentTime <= this.latencySettledAt) {
      // 새 컨텍스트는 장치가 돌기 전까지 출력 지연을 0에 가깝게 알려 준다. 첫 소리가 나가기 전에는
      // 위치가 시작점에 고정돼 있으니, 천천히 따라가지 않고 새 값을 바로 쓴다.
      this.currentLatency = target
    } else {
      this.currentLatency += Math.max(-maxStep, Math.min(target - this.currentLatency, maxStep))
    }
    return this.currentLatency
  }

  beginRun(rate: number, transpose: number): void {
    const { context, graph } = this
    if (!context || !graph) return
    this.latencySettledAt = context.currentTime + this.startDelay
    const bus = (target: Bus) => {
      const gain = context.createGain()
      gain.connect(graph.buses[target])
      return gain
    }
    const buses: Record<Bus, GainNode> = { backing: bus('backing'), guide: bus('guide'), click: bus('click') }
    const files = this.files
    this.run = {
      buses,
      voices: new Map(),
      backingFile: files?.backing
        ? new FilePlayer(context, files.NodeClass, files.backing, buses.backing, rate, transpose)
        : null,
      guideFile: files?.guide ? new FilePlayer(context, files.NodeClass, files.guide, buses.guide, rate, transpose) : null,
      resync: false,
    }
  }

  schedule(window: PlanWindow, info: ScheduleContext): void {
    const { context, graph, run } = this
    if (!context || !graph || !run) return
    const now = context.currentTime
    const timeOf = (song: number) => window.ctxFrom + (song - window.songFrom) / window.rate
    const windowEnd = timeOf(window.songTo)

    if (windowEnd < now) {
      // 타이머가 밀려 이 창의 시간이 이미 지났다. 소리를 몰아서 내지 않고 건너뛴다.
      this.releaseAll(run, now)
      run.resync = true
      return
    }
    const entry = window.entry || run.resync
    run.resync = false
    const cents = info.transpose * 100
    const inCountIn = (song: number) => info.countIn !== null && song >= info.countIn.from - 1e-9 && song < info.countIn.to
    // 카운트인 동안에는 화성(패드·베이스)만 들려주고 가이드 멜로디는 쉰다
    const audible = (event: VoiceEvent, song: number) =>
      (event.kind === 'guide' ? run.guideFile === null && !inCountIn(song) : run.backingFile === null)

    for (const [id, active] of run.voices) {
      if (active.end <= window.songTo) {
        active.voice.release(timeOf(active.end))
        run.voices.delete(id)
      }
    }

    const begin = (event: VoiceEvent, song: number) => {
      if (run.voices.has(event.id) || !audible(event, song)) return
      const voice = startVoice(
        context,
        run.buses[event.kind === 'guide' ? 'guide' : 'backing'],
        { kind: event.kind, midis: event.midis, level: event.level, cents },
        timeOf(song),
      )
      if (event.end <= window.songTo) voice.release(timeOf(event.end))
      else run.voices.set(event.id, { voice, end: event.end })
    }
    if (entry) {
      for (const event of voicesSoundingAt(this.score, window.songFrom)) begin(event, window.songFrom)
    }
    for (const event of voicesStartingIn(this.score, window.songFrom, window.songTo)) begin(event, event.start)

    if (run.backingFile === null) {
      for (const hit of hatsIn(this.score, window.songFrom, window.songTo)) {
        if (inCountIn(hit.time) || (window.limit - hit.time) / window.rate < HAT_TAIL) continue
        playHat(context, run.buses.backing, graph.noise, timeOf(hit.time), hit.level)
      }
    }
    if (info.countIn) {
      const clicks = countInClicksIn(info.countIn.times, window.songFrom, window.songTo)
      for (const hit of clicks) playClick(context, run.buses.click, timeOf(hit.time), hit.level)
    }

    if (entry) {
      run.backingFile?.startAt(window.ctxFrom, window.songFrom, window.rate)
      run.guideFile?.startAt(window.ctxFrom, window.songFrom, window.rate)
    }
    if (window.boundary) {
      this.releaseAll(run, windowEnd)
      run.backingFile?.stopAt(windowEnd)
      run.guideFile?.stopAt(windowEnd)
    }
  }

  setRate(rate: number, at: number): void {
    this.run?.backingFile?.setRate(rate, at)
    this.run?.guideFile?.setRate(rate, at)
  }

  setTranspose(semitones: number, at: number): void {
    const run = this.run
    if (!run) return
    for (const active of run.voices.values()) active.voice.retune(semitones * 100, at)
    run.backingFile?.setTranspose(semitones, at)
    run.guideFile?.setTranspose(semitones, at)
  }

  endRun(): void {
    const { context, run } = this
    this.run = null
    if (!context || !run) return
    const now = context.currentTime
    for (const gain of Object.values(run.buses)) {
      gain.gain.setValueAtTime(1, now)
      gain.gain.linearRampToValueAtTime(0, now + FLUSH_FADE)
    }
    for (const active of run.voices.values()) active.voice.kill()
    run.voices.clear()
    // 페이드가 끝난 뒤에 연결을 끊는다(아직 예약만 된 소리도 함께 사라진다)
    setTimeout(() => {
      run.backingFile?.dispose()
      run.guideFile?.dispose()
      for (const gain of Object.values(run.buses)) gain.disconnect()
    }, 80)
  }

  setVolume(target: 'backing' | 'guide', volume: number): void {
    this.volumes[target] = volume
    const { context, graph } = this
    if (!context || !graph) return
    graph.buses[target].gain.setTargetAtTime(volume * volume, context.currentTime, 0.015)
  }

  onInterrupt(handler: (() => void) | null): void {
    this.interruptHandler = handler
  }

  dispose(): void {
    this.endRun()
    const { context, graph } = this
    this.context = null
    this.graph = null
    this.files = null
    this.clock = null
    if (!context) return
    context.removeEventListener('statechange', this.onStateChange)
    // endRun의 페이드가 끝난 뒤에 그래프를 떼고 컨텍스트를 놓는다
    setTimeout(() => {
      graph?.limiter.disconnect()
      releaseAudioContext(context)
    }, 120)
  }

  /** 지금 나가고 있는 소리 크기(RMS, 0~1). 소리가 실제로 만들어지는지 확인하는 용도. */
  outputLevel(): number {
    const graph = this.graph
    if (!graph) return 0
    graph.analyser.getFloatTimeDomainData(graph.meter)
    let sum = 0
    for (const sample of graph.meter) sum += sample * sample
    return Math.sqrt(sum / graph.meter.length)
  }

  /** 브라우저가 알려 주는 출력 지연(초). 컨텍스트가 없으면 null. */
  reportedOutputLatency(): number | null {
    return this.context ? outputLatencyOf(this.context) : null
  }

  /** 파일 반주가 SoundTouch를 거쳐 내보내는 소리 크기(RMS). 파일 재생 중이 아니면 null. 검증용. */
  fileOutputRms(): number | null {
    return this.run?.backingFile?.outputRms() ?? null
  }

  get mode(): 'synth' | 'file' {
    return this.backingUrl ? 'file' : 'synth'
  }

  private releaseAll(run: Run, at: number): void {
    for (const active of run.voices.values()) active.voice.release(at)
    run.voices.clear()
  }

  private buildGraph(context: AudioContext): Graph {
    const master = context.createGain()
    master.gain.value = 0.9
    const limiter = context.createDynamicsCompressor()
    limiter.threshold.value = -8
    limiter.knee.value = 6
    limiter.ratio.value = 12
    limiter.attack.value = 0.003
    limiter.release.value = 0.15
    const analyser = context.createAnalyser()
    analyser.fftSize = 2048
    master.connect(limiter)
    limiter.connect(context.destination)
    limiter.connect(analyser)
    // 녹화본에는 스피커로 나가는 것과 같은 소리(반주, 가이드, 카운트인)가 들어간다
    connectToRecording(context, limiter, 'backing')
    const bus = (volume: number) => {
      const gain = context.createGain()
      gain.gain.value = volume
      gain.connect(master)
      return gain
    }
    return {
      buses: {
        backing: bus(this.volumes.backing ** 2),
        guide: bus(this.volumes.guide ** 2),
        click: bus(1),
      },
      master,
      limiter,
      analyser,
      noise: createNoiseBuffer(context),
      meter: new Float32Array(analyser.fftSize),
    }
  }
}

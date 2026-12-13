/**
 * AudioContext.currentTime은 오디오 버퍼 단위(수 ms~수십 ms)로 뚝뚝 끊겨서 올라간다.
 * 그대로 화면에 쓰면 스크롤이 미세하게 떨리므로, performance.now()로 사이를 메운 매끈한 시각을 만든다.
 *
 * 원리: (오디오 시각 - 벽시계 시각)은 currentTime이 막 갱신된 순간에 가장 크고 그 값이 참값에 가깝다.
 * 그래서 관측한 차이의 최댓값을 오프셋으로 쓰고, 두 시계의 미세한 속도 차이는 오프셋을 아주 천천히
 * 낮춰서 따라간다.
 *
 * 오디오가 멈춰 있는 동안(새 AudioContext는 running이 된 뒤에도 장치가 열릴 때까지 0.5초쯤
 * currentTime이 0에 머문다. 재생 중 끊김도 같다)에는 벽시계만 흘러 추정이 앞서 나간다.
 * 정상일 때 추정은 실제 currentTime보다 갱신 간격 한 번 이상 앞설 수 없으므로,
 * 그보다 많이 앞서면 멈춘 것으로 보고 실제 값에 다시 맞춘다.
 */

/** 오프셋을 낮추는 속도(초/초). 시계 간 속도 차이(최대 수백 ppm)보다 조금 크게 잡는다. */
const DECAY_PER_SECOND = 0.0005
/** currentTime 갱신 간격을 아직 모를 때 허용하는 앞섬(초) */
const MAX_LEAD = 0.05
const MIN_LEAD = 0.005
/** 관측한 갱신 간격의 몇 배까지 앞서도 정상으로 볼지 */
const LEAD_MARGIN = 1.5

export class SmoothClock {
  private readonly readAudio: () => number
  private readonly readWall: () => number
  private offset: number | null = null
  private lastWall = 0
  private lastAudio = 0
  /** 지금까지 본 currentTime 증가폭 중 가장 작은 값. 갱신 간격의 근사다. */
  private smallestStep = Infinity

  /** readAudio: AudioContext.currentTime(초), readWall: performance.now() / 1000(초) */
  constructor(readAudio: () => number, readWall: () => number) {
    this.readAudio = readAudio
    this.readWall = readWall
  }

  reset(): void {
    this.offset = null
    this.smallestStep = Infinity
  }

  /** 매끈하게 흐르는 오디오 시각. 항상 실제 currentTime 이상이다. */
  read(): number {
    const audio = this.readAudio()
    const wall = this.readWall()
    const observed = audio - wall
    if (this.offset === null) {
      this.offset = observed
    } else {
      if (audio > this.lastAudio) this.smallestStep = Math.min(this.smallestStep, audio - this.lastAudio)
      const leadLimit = Math.max(MIN_LEAD, Math.min(this.smallestStep * LEAD_MARGIN, MAX_LEAD))
      const decayed = this.offset - Math.max(0, wall - this.lastWall) * DECAY_PER_SECOND
      this.offset = decayed - observed > leadLimit ? observed : Math.max(decayed, observed)
    }
    this.lastWall = wall
    this.lastAudio = audio
    return wall + this.offset
  }
}

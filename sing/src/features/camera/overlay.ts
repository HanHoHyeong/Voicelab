/** 미리보기 위에 그리는 스켈레톤 오버레이 */
import type { PostureIssue } from '../../core/types'
import { POSTURE_THRESHOLDS } from './config'
import { LM, type Point3, type PoseInput } from './landmarks'

export interface OverlayColors {
  good: string
  bad: string
  guide: string
  background: string
}

/** 캔버스에는 CSS 변수를 직접 쓸 수 없어 토큰 값을 읽어 온다. */
export function readOverlayColors(element: Element): OverlayColors {
  const style = getComputedStyle(element)
  const token = (name: string) => style.getPropertyValue(name).trim()
  return {
    good: token('--text-muted'),
    bad: token('--warn'),
    guide: token('--text-muted'),
    // 가상 자세의 바탕. 영상이 없을 때의 미리보기 칸과 같은 빈 막대 색(10차 시안의 회색 칸)
    background: token('--track'),
  }
}

interface DrawOptions {
  issues: readonly PostureIssue[]
  colors: OverlayColors
  /** 영상 없이 그림만 보일 때(가상 자세) 배경을 칠하고 팔다리까지 그린다. */
  standalone: boolean
}

const ARM_AND_LEG_LINES: ReadonlyArray<readonly [number, number]> = [
  [LM.leftShoulder, LM.leftElbow],
  [LM.leftElbow, LM.leftWrist],
  [LM.rightShoulder, LM.rightElbow],
  [LM.rightElbow, LM.rightWrist],
  [LM.leftHip, 25],
  [25, 27],
  [LM.rightHip, 26],
  [26, 28],
]

/**
 * 어깨선·목선·상체선을 그린다. 문제가 있는 부위는 경고색으로 칠한다.
 * 캔버스 크기는 영상 해상도와 같아야 한다(좌표는 0~1 정규화 값).
 */
export function drawOverlay(ctx: CanvasRenderingContext2D, input: PoseInput | null, options: DrawOptions): void {
  const { width, height } = ctx.canvas
  const { issues, colors, standalone } = options
  ctx.clearRect(0, 0, width, height)
  if (standalone) {
    ctx.fillStyle = colors.background
    ctx.fillRect(0, 0, width, height)
  }
  if (!input) return

  const lm = input.image
  const min = POSTURE_THRESHOLDS.minVisibility
  const seen = (p: Point3 | undefined): p is Point3 => p !== undefined && (p.visibility ?? 1) >= min
  const unit = Math.max(2, height / 120)
  const has = (issue: PostureIssue) => issues.includes(issue)
  const colorFor = (...related: PostureIssue[]) => (related.some(has) ? colors.bad : colors.good)

  const line = (a: Point3, b: Point3, color: string, thickness = unit) => {
    ctx.strokeStyle = color
    ctx.lineWidth = thickness
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(a.x * width, a.y * height)
    ctx.lineTo(b.x * width, b.y * height)
    ctx.stroke()
  }
  const dot = (p: Point3, color: string, radius = unit * 1.4) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(p.x * width, p.y * height, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  const middle = (a: Point3, b: Point3): Point3 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: 0 })

  const earL = lm[LM.leftEar]
  const earR = lm[LM.rightEar]
  const shL = lm[LM.leftShoulder]
  const shR = lm[LM.rightShoulder]
  const hipL = lm[LM.leftHip]
  const hipR = lm[LM.rightHip]

  if (standalone) {
    for (const [a, b] of ARM_AND_LEG_LINES) {
      if (seen(lm[a]) && seen(lm[b])) line(lm[a], lm[b], colors.guide, unit * 0.7)
    }
    if (seen(lm[LM.nose])) dot(lm[LM.nose], colors.guide)
  }

  if (!seen(shL) || !seen(shR)) return
  const shMid = middle(shL, shR)

  // 수평 기준선: 어깨선이 기울었는지 눈으로 견줄 수 있게 한다.
  ctx.save()
  ctx.setLineDash([unit * 2, unit * 2])
  line({ ...shMid, x: shMid.x - 0.25 }, { ...shMid, x: shMid.x + 0.25 }, colors.guide, unit * 0.5)
  ctx.restore()

  if (seen(hipL) && seen(hipR)) {
    line(shMid, middle(hipL, hipR), colorFor('slouch'))
    line(hipL, hipR, colors.guide, unit * 0.7)
  }

  const shoulderColor = colorFor('shoulderTilt', 'shoulderRaised', 'shoulderRounded')
  line(shL, shR, shoulderColor, unit * 1.6)

  if (seen(earL) && seen(earR)) {
    const earMid = middle(earL, earR)
    line(shMid, earMid, colorFor('headForward', 'shoulderRaised'))
    line(earL, earR, colorFor('headForward'), unit * 0.8)
    dot(earL, colorFor('headForward'))
    dot(earR, colorFor('headForward'))
  }
  dot(shL, shoulderColor, unit * 2)
  dot(shR, shoulderColor, unit * 2)
}

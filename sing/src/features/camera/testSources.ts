/**
 * 카메라가 없는 환경에서 모델 로딩·추론 경로를 확인하기 위한 테스트 입력.
 * 캔버스에 그린 그림이나 사용자가 고른 파일을 스트림으로 만들어 카메라 대신 넣는다.
 * (파일은 브라우저 안에서만 읽고 어디에도 올리지 않는다.)
 */

export interface TestSource {
  stream: MediaStream
  /** 그리기를 멈추고 자원을 푼다 */
  stop(): void
}

const WIDTH = 640
const HEIGHT = 480
const DRAW_INTERVAL_MS = 66

function makeCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('2D 캔버스를 만들 수 없습니다.')
  return { canvas, ctx }
}

function streamFrom(canvas: HTMLCanvasElement, draw: () => void, cleanup?: () => void): TestSource {
  draw()
  const stream = canvas.captureStream(15)
  // 가려진 탭에서도 프레임이 흐르도록 requestAnimationFrame 대신 타이머로 그린다.
  const timer = window.setInterval(draw, DRAW_INTERVAL_MS)
  return {
    stream,
    stop() {
      window.clearInterval(timer)
      stream.getTracks().forEach((track) => track.stop())
      cleanup?.()
    },
  }
}

/**
 * 캔버스에 그린 사람 모양 그림. 실제 사람이 아니라서 모델이 사람으로 잡지 못할 수 있다
 * (그 경우 "사람이 보이지 않아요"가 뜨는 것이 정상이며, 모델 로딩과 추론이 도는지 확인하는 용도다).
 */
export function createFigureSource(): TestSource {
  const { canvas, ctx } = makeCanvas()
  const startedAt = performance.now()

  const draw = () => {
    const t = (performance.now() - startedAt) / 1000
    const sway = Math.sin(t * 0.8) * 12
    const cx = WIDTH / 2 + sway

    ctx.fillStyle = '#8a8f98'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)

    // 몸통과 팔
    ctx.fillStyle = '#2f4f8f'
    ctx.beginPath()
    ctx.moveTo(cx - 105, 215)
    ctx.quadraticCurveTo(cx, 180, cx + 105, 215)
    ctx.lineTo(cx + 130, 430)
    ctx.lineTo(cx + 95, 430)
    ctx.lineTo(cx + 80, 290)
    ctx.lineTo(cx + 70, HEIGHT)
    ctx.lineTo(cx - 70, HEIGHT)
    ctx.lineTo(cx - 80, 290)
    ctx.lineTo(cx - 95, 430)
    ctx.lineTo(cx - 130, 430)
    ctx.closePath()
    ctx.fill()

    // 목과 얼굴
    ctx.fillStyle = '#e0b090'
    ctx.fillRect(cx - 18, 165, 36, 40)
    ctx.beginPath()
    ctx.ellipse(cx, 115, 48, 62, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(cx - 50, 118, 8, 14, 0, 0, Math.PI * 2)
    ctx.ellipse(cx + 50, 118, 8, 14, 0, 0, Math.PI * 2)
    ctx.fill()

    // 머리카락, 눈, 코, 입
    ctx.fillStyle = '#2a211c'
    ctx.beginPath()
    ctx.ellipse(cx, 78, 50, 34, 0, Math.PI, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(cx - 18, 108, 6, 4, 0, 0, Math.PI * 2)
    ctx.ellipse(cx + 18, 108, 6, 4, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#8a5a44'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(cx, 112)
    ctx.lineTo(cx - 5, 132)
    ctx.lineTo(cx + 4, 133)
    ctx.stroke()
    ctx.strokeStyle = '#a04040'
    ctx.beginPath()
    ctx.moveTo(cx - 14, 150)
    ctx.quadraticCurveTo(cx, 158, cx + 14, 150)
    ctx.stroke()
  }

  return streamFrom(canvas, draw)
}

/** 화면 비를 지키며 캔버스 가운데에 맞춰 그린다. */
function drawContained(ctx: CanvasRenderingContext2D, image: CanvasImageSource, width: number, height: number) {
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  if (width === 0 || height === 0) return
  const scale = Math.min(WIDTH / width, HEIGHT / height)
  const w = width * scale
  const h = height * scale
  ctx.drawImage(image, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h)
}

/** 사용자가 고른 이미지·영상 파일을 카메라 대신 넣는다. */
export async function createFileSource(file: File): Promise<TestSource> {
  const { canvas, ctx } = makeCanvas()
  const url = URL.createObjectURL(file)

  if (file.type.startsWith('video/')) {
    const video = document.createElement('video')
    video.src = url
    video.muted = true
    video.loop = true
    video.playsInline = true
    try {
      await video.play()
    } catch (error) {
      URL.revokeObjectURL(url)
      throw error
    }
    return streamFrom(
      canvas,
      () => drawContained(ctx, video, video.videoWidth, video.videoHeight),
      () => {
        video.pause()
        video.removeAttribute('src')
        URL.revokeObjectURL(url)
      },
    )
  }

  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
  return streamFrom(
    canvas,
    () => drawContained(ctx, image, image.naturalWidth, image.naturalHeight),
    () => URL.revokeObjectURL(url),
  )
}

import { useEffect, useRef } from 'react'
import type { SingSession } from './session'
import { drawStage, readStageStyle, type StageView } from './stageRenderer'

interface StageCanvasProps {
  session: SingSession
  view: StageView
}

/**
 * 음정 띠를 그리는 캔버스.
 * requestAnimationFrame으로 직접 그리고, 크기와 devicePixelRatio가 바뀌면 버퍼와 토큰 값을 다시 맞춘다.
 */
export function StageCanvas({ session, view }: StageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef(view)

  useEffect(() => {
    viewRef.current = view
  }, [view])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let style = readStageStyle(canvas)
    let width = 0
    let height = 0
    let ratio = 0

    // 크기가 바뀌면 기기 구분(폰·컴퓨터)에 따라 글자 크기 토큰도 바뀔 수 있어 함께 다시 읽는다
    const fit = () => {
      const rect = canvas.getBoundingClientRect()
      width = Math.round(rect.width)
      height = Math.round(rect.height)
      ratio = Math.min(window.devicePixelRatio || 1, 3)
      canvas.width = Math.max(1, Math.round(width * ratio))
      canvas.height = Math.max(1, Math.round(height * ratio))
      style = readStageStyle(canvas)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(canvas)
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')
    const onScheme = () => {
      style = readStageStyle(canvas)
    }
    scheme.addEventListener('change', onScheme)

    let id = requestAnimationFrame(function frame() {
      // 창을 다른 모니터로 옮기거나 확대하면 배율이 바뀐다
      if (Math.min(window.devicePixelRatio || 1, 3) !== ratio) fit()
      if (width > 0 && height > 0) {
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
        drawStage(ctx, width, height, session, session.engine.transport.now(), viewRef.current, style)
      }
      id = requestAnimationFrame(frame)
    })
    return () => {
      cancelAnimationFrame(id)
      observer.disconnect()
      scheme.removeEventListener('change', onScheme)
    }
  }, [session])

  return (
    <canvas
      ref={canvasRef}
      className="sing-canvas"
      role="img"
      aria-label="기준 노트와 내 목소리의 음높이 그래프. 가로는 시간, 세로는 음높이입니다."
    />
  )
}

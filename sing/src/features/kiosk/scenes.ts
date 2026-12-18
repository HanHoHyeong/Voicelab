/**
 * 노래방 배경 영상 대신 쓰는 움직이는 배경(캔버스로 그린다). 영상 파일이 없어도 노래방처럼 화면이 살아 있게 한다.
 * 영상 파일을 쓰고 싶으면 src/data/local/_backgrounds/ 에 mp4·webm·jpg를 넣는다(KioskBackdrop이 먼저 쓴다).
 * 각 장면은 작은 해상도로 그려 CSS로 늘린다. 움직임 줄이기 설정이면 첫 장면만 그린다.
 */
export type SceneId = 'night-city' | 'aurora' | 'rain' | 'sunset-sea'

export const SCENES: { id: SceneId; label: string }[] = [
  { id: 'night-city', label: '밤 도시' },
  { id: 'rain', label: '비 오는 창' },
  { id: 'aurora', label: '오로라' },
  { id: 'sunset-sea', label: '노을 바다' },
]

/** 0~1 고정 난수(같은 seed면 같은 값) */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => void

function nightCity(seed: number): Draw {
  const r = rng(seed)
  const lights = Array.from({ length: 46 }, () => ({ x: r(), y: r() * 0.75, size: 0.02 + r() * 0.07, hue: [200, 320, 45, 180][Math.floor(r() * 4)], speed: 0.004 + r() * 0.012, phase: r() * 6.28 }))
  const buildings = Array.from({ length: 26 }, (_, i) => ({ x: i / 26 + (r() - 0.5) * 0.02, w: 0.03 + r() * 0.05, h: 0.18 + r() * 0.42, rows: 6 + Math.floor(r() * 14), lit: r() }))
  return (ctx, w, h, t) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#070a24')
    sky.addColorStop(0.55, '#1a1450')
    sky.addColorStop(1, '#3a1650')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    for (const light of lights) {
      const x = ((light.x + t * light.speed) % 1.1) * w - 0.05 * w
      const y = light.y * h + Math.sin(t * 0.6 + light.phase) * h * 0.02
      const radius = light.size * h
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius)
      const alpha = 0.28 + 0.14 * Math.sin(t * 1.3 + light.phase)
      glow.addColorStop(0, `hsla(${light.hue}, 90%, 65%, ${alpha})`)
      glow.addColorStop(1, `hsla(${light.hue}, 90%, 50%, 0)`)
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
    for (const b of buildings) {
      const bx = b.x * w
      const bw = b.w * w
      const bh = b.h * h
      ctx.fillStyle = '#0a0b1e'
      ctx.fillRect(bx, h - bh, bw, bh)
      const cell = bh / b.rows
      for (let row = 1; row < b.rows; row++) {
        for (let col = 0; col < 3; col++) {
          const on = Math.sin(row * 12.9 + col * 78.2 + b.lit * 40 + Math.floor(t / 4 + b.lit * 3)) > 0.35
          if (!on) continue
          ctx.fillStyle = col % 2 ? 'rgba(255, 214, 140, 0.75)' : 'rgba(150, 220, 255, 0.6)'
          ctx.fillRect(bx + bw * (0.15 + col * 0.28), h - bh + row * cell, bw * 0.14, cell * 0.35)
        }
      }
    }
    const haze = ctx.createLinearGradient(0, h * 0.6, 0, h)
    haze.addColorStop(0, 'rgba(255, 80, 160, 0)')
    haze.addColorStop(1, 'rgba(255, 80, 160, 0.18)')
    ctx.fillStyle = haze
    ctx.fillRect(0, h * 0.6, w, h * 0.4)
  }
}

function rain(seed: number): Draw {
  const r = rng(seed)
  const bokeh = Array.from({ length: 30 }, () => ({ x: r(), y: r(), size: 0.04 + r() * 0.1, hue: [30, 200, 340, 50][Math.floor(r() * 4)], phase: r() * 6.28 }))
  const drops = Array.from({ length: 140 }, () => ({ x: r(), y: r(), len: 0.02 + r() * 0.05, speed: 0.25 + r() * 0.5 }))
  const beads = Array.from({ length: 60 }, () => ({ x: r(), y: r(), size: 0.003 + r() * 0.008 }))
  return (ctx, w, h, t) => {
    const bg = ctx.createLinearGradient(0, 0, w, h)
    bg.addColorStop(0, '#0b1a2e')
    bg.addColorStop(1, '#142a3c')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'
    for (const b of bokeh) {
      const x = b.x * w + Math.sin(t * 0.15 + b.phase) * w * 0.01
      const y = b.y * h
      const radius = b.size * h
      const glow = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius)
      glow.addColorStop(0, `hsla(${b.hue}, 85%, 62%, ${0.26 + 0.08 * Math.sin(t + b.phase)})`)
      glow.addColorStop(1, `hsla(${b.hue}, 80%, 60%, 0)`)
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = 'rgba(190, 220, 255, 0.28)'
    ctx.lineWidth = Math.max(1, w / 900)
    ctx.beginPath()
    for (const d of drops) {
      const y = ((d.y + t * d.speed) % 1.1) * h - 0.05 * h
      const x = d.x * w - y * 0.05
      ctx.moveTo(x, y)
      ctx.lineTo(x - d.len * h * 0.05, y + d.len * h)
    }
    ctx.stroke()
    ctx.fillStyle = 'rgba(220, 235, 255, 0.35)'
    for (const bead of beads) {
      ctx.beginPath()
      ctx.arc(bead.x * w, ((bead.y + t * 0.004) % 1) * h, bead.size * h, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function aurora(seed: number): Draw {
  const r = rng(seed)
  const stars = Array.from({ length: 120 }, () => ({ x: r(), y: r() * 0.7, size: r(), phase: r() * 6.28 }))
  const ribbons = [
    { hue: 160, y: 0.35, amp: 0.08, speed: 0.12 },
    { hue: 190, y: 0.42, amp: 0.06, speed: 0.09 },
    { hue: 290, y: 0.3, amp: 0.05, speed: 0.07 },
  ]
  return (ctx, w, h, t) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#020615')
    sky.addColorStop(1, '#0b1f33')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    for (const star of stars) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.5 * Math.abs(Math.sin(t * 0.8 + star.phase)) * star.size})`
      ctx.fillRect(star.x * w, star.y * h, 1 + star.size * 1.5, 1 + star.size * 1.5)
    }
    ctx.globalCompositeOperation = 'lighter'
    for (const ribbon of ribbons) {
      for (let i = 0; i < 18; i++) {
        ctx.beginPath()
        const offset = i * 0.012
        for (let x = 0; x <= 1.001; x += 0.02) {
          const y = ribbon.y + offset + Math.sin(x * 5 + t * ribbon.speed * 6 + i * 0.1) * ribbon.amp + Math.sin(x * 11 - t * ribbon.speed * 3) * ribbon.amp * 0.4
          if (x === 0) ctx.moveTo(x * w, y * h)
          else ctx.lineTo(x * w, y * h)
        }
        ctx.strokeStyle = `hsla(${ribbon.hue + i * 2}, 95%, 62%, ${0.13 * (1 - i / 18)})`
        ctx.lineWidth = h * 0.02
        ctx.stroke()
      }
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#030812'
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let x = 0; x <= 1.001; x += 0.05) ctx.lineTo(x * w, h * (0.86 - 0.06 * Math.abs(Math.sin(x * 7 + seed))))
    ctx.lineTo(w, h)
    ctx.fill()
  }
}

function sunsetSea(seed: number): Draw {
  const r = rng(seed)
  const sparkles = Array.from({ length: 90 }, () => ({ x: r(), y: 0.62 + r() * 0.38, phase: r() * 6.28 }))
  return (ctx, w, h, t) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62)
    sky.addColorStop(0, '#2a1a5e')
    sky.addColorStop(0.55, '#c3457a')
    sky.addColorStop(1, '#ffb25c')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h * 0.62)
    const sunY = h * (0.5 + 0.02 * Math.sin(t * 0.05))
    const sun = ctx.createRadialGradient(w * 0.5, sunY, 0, w * 0.5, sunY, h * 0.22)
    sun.addColorStop(0, 'rgba(255, 236, 180, 1)')
    sun.addColorStop(0.35, 'rgba(255, 190, 110, 0.8)')
    sun.addColorStop(1, 'rgba(255, 140, 90, 0)')
    ctx.fillStyle = sun
    ctx.fillRect(0, 0, w, h * 0.62)
    const sea = ctx.createLinearGradient(0, h * 0.62, 0, h)
    sea.addColorStop(0, '#6a2f6e')
    sea.addColorStop(1, '#14143a')
    ctx.fillStyle = sea
    ctx.fillRect(0, h * 0.62, w, h * 0.38)
    ctx.strokeStyle = 'rgba(255, 190, 140, 0.25)'
    ctx.lineWidth = Math.max(1, h / 400)
    for (let i = 0; i < 14; i++) {
      const y = h * (0.64 + i * 0.026)
      ctx.beginPath()
      for (let x = 0; x <= 1.001; x += 0.02) {
        const yy = y + Math.sin(x * 20 + t * (0.8 + i * 0.05) + i) * h * 0.003 * (1 + i * 0.3)
        if (x === 0) ctx.moveTo(x * w, yy)
        else ctx.lineTo(x * w, yy)
      }
      ctx.stroke()
    }
    for (const s of sparkles) {
      const near = 1 - Math.min(1, Math.abs(s.x - 0.5) * 3)
      const a = near * (0.4 + 0.6 * Math.max(0, Math.sin(t * 3 + s.phase)))
      if (a < 0.05) continue
      ctx.fillStyle = `rgba(255, 230, 180, ${a})`
      ctx.fillRect(s.x * w, s.y * h, w / 200, h / 500)
    }
  }
}

const FACTORIES: Record<SceneId, (seed: number) => Draw> = {
  'night-city': nightCity,
  rain,
  aurora,
  'sunset-sea': sunsetSea,
}

/** 곡 id로 장면을 고른다(같은 곡은 늘 같은 장면). */
const SONG_SCENES: Record<string, SceneId> = { 'dont-be-happy': 'rain' }

export function sceneFor(songId: string | null): SceneId {
  if (!songId) return 'night-city'
  if (SONG_SCENES[songId]) return SONG_SCENES[songId]
  let hash = 0
  for (const char of songId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return SCENES[hash % SCENES.length].id
}

/** 캔버스에 장면을 계속 그린다. 돌려준 함수를 부르면 멈춘다. */
export function runScene(canvas: HTMLCanvasElement, id: SceneId, seed = 7): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const draw = FACTORIES[id](seed)
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const fit = () => {
    const rect = canvas.getBoundingClientRect()
    // 반 해상도로 그려도 흐린 배경이라 티가 나지 않는다
    canvas.width = Math.max(2, Math.round(rect.width * 0.5))
    canvas.height = Math.max(2, Math.round(rect.height * 0.5))
  }
  fit()
  const observer = new ResizeObserver(fit)
  observer.observe(canvas)
  const started = performance.now()
  let id2 = 0
  const frame = () => {
    draw(ctx, canvas.width, canvas.height, (performance.now() - started) / 1000)
    if (!still) id2 = requestAnimationFrame(frame)
  }
  frame()
  return () => {
    cancelAnimationFrame(id2)
    observer.disconnect()
  }
}

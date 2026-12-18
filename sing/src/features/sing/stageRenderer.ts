/**
 * 노래 중 화면의 음정 띠(Canvas). 가로는 곡 시간, 세로는 음높이다.
 * 지금 선은 왼쪽에서 30% 자리에 고정되고 막대가 오른쪽에서 흘러온다.
 * 그리는 것: 눈금선 셋, 막대(빈 막대 색, 맞게 부른 부분만 청록), 막대 아래 음절, 막대 위 힌트,
 * 목소리 선, 지금 선, 목소리 점. 매 프레임 SingSession을 직접 읽어 그리며 React 상태를 건드리지 않는다.
 */
import type { PitchFrame } from '../../core/contracts'
import { noteAt } from '../../core/music'
import type { Note, Technique } from '../../core/types'
import { centsError, isVoiced, judgeNote, lowerBound, techniqueSucceeded, type NoteResult, type PitchRun } from './judge'
import type { SingSession } from './session'

/** 캔버스가 쓰는 색과 크기. 모두 CSS 토큰에서 읽어 기기(폰·컴퓨터·부스)와 밝기를 따른다. */
export interface StageStyle {
  text: string
  muted: string
  border: string
  track: string
  accent: string
  onText: string
  font: string
  /** 막대 두께와 모서리 */
  bar: number
  barRadius: number
  /** 지금 선과 목소리 선의 두께 */
  mark: number
  /** 막대 아래 음절의 글자 크기, 막대와 음절·힌트 사이 간격 */
  syllableSize: number
  gap: number
}

export function readStageStyle(element: Element): StageStyle {
  const style = getComputedStyle(element)
  const token = (name: string) => style.getPropertyValue(name).trim()
  const size = (name: string, fallback: number) => Number.parseFloat(token(name)) || fallback
  return {
    text: token('--text'),
    muted: token('--text-muted'),
    border: token('--border'),
    track: token('--track'),
    accent: token('--accent'),
    onText: token('--on-text'),
    font: style.fontFamily || 'sans-serif',
    bar: size('--bar', 10),
    barRadius: size('--radius-bar', 3),
    mark: size('--mark', 2),
    syllableSize: size('--text-1', 12),
    gap: size('--space-1', 4),
  }
}

/** 설정 창의 힌트·막대 아래 가사 스위치 */
export interface StageView {
  hints: boolean
  syllables: boolean
}

/** 화면에 보이는 시간 길이(초)의 기준. 넓은 화면일수록 1초가 넓어진다. */
const VISIBLE_SECONDS = 9
const NOW_RATIO = 0.3
/** 눈금선의 높이(띠 높이에 대한 비율). 곡의 가장 높은 음과 가장 낮은 음이 바깥 두 선에 온다. */
const GUIDES = [0.22, 0.5, 0.78]

/** 힌트로 보여 주는 기법. 롱톤은 긴 막대만으로 보여서 힌트를 두지 않는다(docs/design/DESIGN.md 2절). */
const HINTS: Technique[] = ['bendUp', 'bendDown', 'vibrato']

/** 힌트 아이콘(24 격자). 시안의 올림음·내림음·바이브레이션 아이콘과 같다. */
const HINT_PATHS: Partial<Record<Technique, string>> = {
  bendUp: 'M5 16.5c5 0 8.5-3 12.5-9M12.5 7H18v5.5',
  bendDown: 'M5 7.5c5 0 8.5 3 12.5 9M12.5 17H18v-5.5',
  vibrato: 'M4.5 12q2.5-5.5 5 0t5 0 5 0',
}

let hintPaths: Partial<Record<Technique, Path2D>> | null = null

function hintPath(technique: Technique): Path2D | undefined {
  hintPaths ??= Object.fromEntries(Object.entries(HINT_PATHS).map(([name, d]) => [name, new Path2D(d)]))
  return hintPaths[technique]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

interface Layout {
  width: number
  height: number
  now: number
  pxPerSec: number
  nowX: number
  hintSize: number
  x: (time: number) => number
  y: (midi: number) => number
}

function buildLayout(
  session: SingSession,
  width: number,
  height: number,
  now: number,
  view: StageView,
  style: StageStyle,
): Layout {
  const { song, engine } = session
  let low = Infinity
  let high = -Infinity
  for (const note of song.notes) {
    low = Math.min(low, note.midi)
    high = Math.max(high, note.midi)
  }
  const transpose = engine.transport.transpose
  const pxPerSec = clamp(width / VISIBLE_SECONDS, 70, 260)
  const nowX = Math.round(width * NOW_RATIO)
  const hintSize = style.bar * 1.8
  // 가장 높은 막대 위의 힌트와 가장 낮은 막대 아래의 음절이 띠 밖으로 나가지 않게 한다
  const hintRoom = view.hints ? style.gap * 2 + hintSize : style.gap
  const syllableRoom = view.syllables ? style.gap * 2 + style.syllableSize : style.gap
  const top = Math.max(height * GUIDES[0], hintRoom + style.bar / 2)
  const bottom = Math.max(top, Math.min(height * GUIDES[2], height - syllableRoom - style.bar / 2))
  const span = high - low
  return {
    width,
    height,
    now,
    pxPerSec,
    nowX,
    hintSize,
    x: (time) => nowX + (time - now) * pxPerSec,
    y: (midi) => (span > 0 ? top + ((high + transpose - midi) / span) * (bottom - top) : (top + bottom) / 2),
  }
}

function drawGuides(ctx: CanvasRenderingContext2D, layout: Layout, style: StageStyle): void {
  ctx.strokeStyle = style.border
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const ratio of GUIDES) {
    const y = Math.round(layout.height * ratio) + 0.5
    ctx.moveTo(0, y)
    ctx.lineTo(layout.width, y)
  }
  ctx.stroke()
}

/** 이 노트의 맞음·높음·낮음 구간. 아직 재생 위치가 닿지 않았으면 null. */
function runsFor(session: SingSession, index: number, note: Note, now: number): { runs: PitchRun[]; result: NoteResult | null } | null {
  if (note.start > now) return null
  const stored = index < session.nextIndex ? session.results[index] : null
  if (stored) return { runs: stored.runs, result: stored }
  if (index < session.nextIndex) return null
  return { runs: judgeNote(note, session.frames, session.judgeOptions(), now).runs, result: null }
}

function drawNotes(ctx: CanvasRenderingContext2D, layout: Layout, session: SingSession, style: StageStyle, view: StageView): void {
  const { song, engine } = session
  const transpose = engine.transport.transpose
  const { bar, gap } = style
  const { hintSize } = layout
  ctx.font = `${style.syllableSize}px ${style.font}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'

  for (let index = 0; index < song.notes.length; index++) {
    const note = song.notes[index]
    const x0 = layout.x(note.start)
    const x1 = layout.x(note.start + note.duration)
    if (x1 < -hintSize * 3 || x0 > layout.width) continue

    // 이어진 음끼리 붙어 보이지 않게 끝을 조금 띄운다
    const width = Math.max(bar / 2, x1 - x0 - Math.min(style.mark, (x1 - x0) / 4))
    const centerY = layout.y(note.midi + transpose)
    const top = centerY - bar / 2

    ctx.beginPath()
    ctx.roundRect(x0, top, width, bar, Math.min(style.barRadius, bar / 2, width / 2))
    // 가성으로 부를 음(곡 자료에 확실히 적힌 곳)은 힌트가 켜져 있으면 속이 빈 막대로 그린다
    if (view.hints && note.register === 'falsetto') {
      ctx.strokeStyle = style.text
      ctx.lineWidth = Math.max(1, style.mark * 0.75)
      ctx.stroke()
    } else {
      ctx.fillStyle = style.track
      ctx.fill()
    }

    const judged = runsFor(session, index, note, layout.now)
    if (judged) {
      ctx.save()
      ctx.clip()
      ctx.fillStyle = style.accent
      for (const run of judged.runs) {
        if (run.kind !== 'hit') continue
        const rx = layout.x(run.start)
        ctx.fillRect(rx, top, layout.x(run.end) - rx + 0.5, bar)
      }
      ctx.restore()
    }

    if (view.syllables && note.lyric) {
      // 부르기 시작한 음절은 글자색, 아직 안 부른 음절은 보조 글자색
      ctx.fillStyle = layout.now >= note.start ? style.text : style.muted
      ctx.fillText(note.lyric, x0, top + bar + gap)
    }

    if (view.hints && note.techniques) {
      drawHints(ctx, note.techniques, x0, top - gap - hintSize, hintSize, gap, judged?.result ?? null, style)
    }
  }
}

/** 막대 위의 동그란 힌트. 기법을 해낸 노트는 청록으로 바뀐다. */
function drawHints(
  ctx: CanvasRenderingContext2D,
  techniques: Technique[],
  left: number,
  top: number,
  size: number,
  gap: number,
  result: NoteResult | null,
  style: StageStyle,
): void {
  let x = left
  for (const technique of techniques) {
    const path = HINTS.includes(technique) ? hintPath(technique) : undefined
    if (!path) continue
    const done = result !== null && techniqueSucceeded(result, technique)
    ctx.beginPath()
    ctx.arc(x + size / 2, top + size / 2, size / 2, 0, Math.PI * 2)
    ctx.fillStyle = done ? style.accent : style.text
    ctx.fill()

    const icon = size * 0.72
    ctx.save()
    ctx.translate(x + (size - icon) / 2, top + (size - icon) / 2)
    ctx.scale(icon / 24, icon / 24)
    ctx.strokeStyle = style.onText
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.stroke(path)
    ctx.restore()
    x += size + gap
  }
}

/** 옥타브 무시가 켜져 있으면 목소리를 기준음과 같은 옥타브로 접어 그린다 */
function displayMidi(frame: PitchFrame, ignoreOctave: boolean, notes: Note[], transpose: number): number {
  const midi = frame.midi as number
  if (!ignoreOctave) return midi
  const note = noteAt(notes, frame.time)
  if (!note) return midi
  const target = note.midi + transpose
  return target + centsError(midi, target, true) / 100
}

function voiceY(layout: Layout, style: StageStyle, midi: number): number {
  return clamp(layout.y(midi), style.mark, layout.height - style.mark)
}

function drawVoice(ctx: CanvasRenderingContext2D, layout: Layout, session: SingSession, style: StageStyle): void {
  const { frames, song, engine } = session
  if (frames.length === 0) return
  const transpose = engine.transport.transpose
  const firstVisible = layout.now - layout.nowX / layout.pxPerSec
  const lastVisible = layout.now + 0.05

  ctx.strokeStyle = style.text
  ctx.lineWidth = style.mark
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.beginPath()
  let previousTime = -Infinity
  for (let i = lowerBound(frames, firstVisible - 0.1); i < frames.length; i++) {
    const frame = frames[i]
    if (frame.time > lastVisible) break
    if (!isVoiced(frame)) {
      previousTime = -Infinity
      continue
    }
    const x = layout.x(frame.time)
    const y = voiceY(layout, style, displayMidi(frame, session.ignoreOctave, song.notes, transpose))
    if (frame.time - previousTime > 0.1) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
    previousTime = frame.time
  }
  ctx.stroke()
  ctx.lineCap = 'butt'
}

/** 지금 선과, 지금 소리를 내고 있으면 그 높이의 목소리 점 */
function drawNow(ctx: CanvasRenderingContext2D, layout: Layout, session: SingSession, style: StageStyle): void {
  const x = layout.nowX
  ctx.fillStyle = style.muted
  ctx.fillRect(x - style.mark / 2, 0, style.mark, layout.height)

  const last = session.frames[session.frames.length - 1]
  if (!last || !isVoiced(last) || layout.now - last.time > 0.12 || last.time > layout.now + 0.05) return
  const midi = displayMidi(last, session.ignoreOctave, session.song.notes, session.engine.transport.transpose)
  ctx.beginPath()
  ctx.arc(x, voiceY(layout, style, midi), style.bar * 0.6, 0, Math.PI * 2)
  ctx.fillStyle = style.text
  ctx.fill()
}

export function drawStage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  session: SingSession,
  now: number,
  view: StageView,
  style: StageStyle,
): void {
  ctx.clearRect(0, 0, width, height)
  const layout = buildLayout(session, width, height, now, view, style)
  drawGuides(ctx, layout, style)
  drawNotes(ctx, layout, session, style, view)
  drawVoice(ctx, layout, session, style)
  drawNow(ctx, layout, session, style)
}

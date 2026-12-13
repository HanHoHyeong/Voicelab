import type { PitchFrame, PitchSource, Transport } from '../contracts'
import { noteAt } from '../music'
import type { Note, Song } from '../types'

const FRAME_MS = 20

/** 노트마다 고정된 0~1 난수(같은 노트는 항상 같은 값) */
function noteRandom(note: Note, salt: number): number {
  const x = Math.sin((note.start * 1000 + salt) * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

/**
 * 멜로디를 따라 부르는 가짜 목소리. 마이크 없이 화면을 개발·검증할 때 쓴다.
 * 일부 노트는 일부러 낮거나 높게 부르고, 음 시작은 아래에서 끌어올리며, vibrato 표기가 있으면 떤다.
 */
export function mockSungMidi(note: Note, time: number, transpose: number): number {
  const target = note.midi + transpose
  const roll = noteRandom(note, 1)
  let offset = (noteRandom(note, 2) - 0.5) * 0.3
  if (roll < 0.12) offset = -0.6 - noteRandom(note, 3) * 0.6
  else if (roll < 0.18) offset = 0.6 + noteRandom(note, 3) * 0.4

  const elapsed = time - note.start
  const scoop = elapsed < 0.08 ? -1 * (1 - elapsed / 0.08) : 0
  const vibrato =
    note.techniques?.includes('vibrato') && elapsed > note.duration * 0.3
      ? Math.sin(elapsed * 2 * Math.PI * 5.5) * 0.4
      : 0
  const jitter = Math.sin(time * 91.7) * 0.04
  return target + offset + scoop + vibrato + jitter
}

export class MockPitchSource implements PitchSource {
  readonly kind = 'mock' as const
  private readonly song: Song
  private readonly transport: Transport
  private handlers = new Set<(frame: PitchFrame) => void>()
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(song: Song, transport: Transport) {
    this.song = song
    this.transport = transport
  }

  async start(): Promise<void> {
    this.timer ??= setInterval(() => this.emitFrame(), FRAME_MS)
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  subscribe(handler: (frame: PitchFrame) => void): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }

  private emitFrame(): void {
    if (this.transport.state !== 'playing' || this.transport.isCountIn()) return
    const time = this.transport.now()
    const note = noteAt(this.song.notes, time)
    const frame: PitchFrame = note
      ? {
          time,
          midi: mockSungMidi(note, time, this.transport.transpose),
          clarity: 0.95,
          rms: note.dynamics ?? 0.6,
        }
      : { time, midi: null, clarity: 0, rms: 0 }
    for (const handler of this.handlers) handler(frame)
  }
}

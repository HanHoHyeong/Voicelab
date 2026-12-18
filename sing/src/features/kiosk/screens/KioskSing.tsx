import { useCallback, useEffect, useRef, useState } from 'react'
import { createEngine } from '../../../core/engine'
import type { Song } from '../../../core/types'
import { SONGS } from '../../../data/songs'
import { SingSession } from '../../sing/session'
import type { Command, QueueEntry, RoomState } from '../api'
import { remainingText } from '../hooks'
import { KaraokeScreen } from '../KaraokeScreen'
import { LAYERS, type LayerId, type Layers } from '../views'

const songOf = (id: string) => SONGS.find((song) => song.id === id)
const DEMO_VOICE = new URLSearchParams(window.location.hash.split('?')[1] ?? '').has('demo')

export function KioskSing({
  song,
  entry,
  practice,
  room,
  commandRef,
  fullscreen,
  onToggleFullscreen,
  layers,
  onToggleLayer,
  onDone,
}: {
  song: Song
  entry: QueueEntry | null
  practice: number | null
  room: RoomState | null
  commandRef: React.RefObject<(command: Command) => void>
  fullscreen: boolean
  onToggleFullscreen: () => void
  layers: Layers
  onToggleLayer: (id: LayerId) => void
  onDone: (result: { score: number | null; phrases: (number | null)[]; stopped: boolean }) => void
}) {
  const [session, setSession] = useState<SingSession | null>(null)
  const [demo, setDemo] = useState(false)
  const doneRef = useRef(false)

  // 엔진 준비: 마이크가 없으면 데모 목소리로 돈다
  useEffect(() => {
    let alive = true
    let created: SingSession | null = null
    ;(async () => {
      let engine = createEngine(song, DEMO_VOICE ? { pitch: 'mock' } : undefined)
      try {
        await engine.pitch.start()
      } catch {
        engine.dispose()
        engine = createEngine(song, { pitch: 'mock' })
        await engine.pitch.start()
        if (alive) setDemo(true)
      }
      if (!alive) {
        engine.dispose()
        return
      }
      if (DEMO_VOICE) setDemo(true)
      engine.transport.setTranspose(entry?.transpose ?? 0)
      engine.transport.setRate(entry?.rate ?? 1)
      created = new SingSession(song, engine)
      created.setIgnoreOctave(true)
      if (practice !== null) {
        const phrase = song.phrases[practice]
        created.startLoop({ start: phrase.start, end: phrase.end, label: `소절 ${practice + 1}`, countInBeats: 4, repeat: 3 })
      }
      if (import.meta.env.DEV) (window as unknown as { __singSession?: SingSession }).__singSession = created
      setSession(created)
    })()
    return () => {
      alive = false
      created?.dispose()
    }
  }, [song, entry, practice])

  const finish = useCallback(
    (stopped: boolean) => {
      if (!session || doneRef.current) return
      doneRef.current = true
      session.pause()
      const summary = session.summary()
      onDone({
        score: summary.judged > 0 ? Math.round(summary.total) : null,
        phrases: session.phraseScores().map((score) => (score === null ? null : Math.round(score))),
        stopped,
      })
    },
    [session, onDone],
  )

  // 리모컨 명령
  useEffect(() => {
    commandRef.current = (command: Command) => {
      if (!session) return
      if (command.action === 'pause') session.pause()
      else if (command.action === 'resume') session.play()
      else if (command.action === 'restart') session.restart()
      else if (command.action === 'key' && command.value !== null) session.setTranspose(command.value)
      else if (command.action === 'tempo' && command.value !== null) session.setRate(command.value)
      else if (command.action === 'stop') finish(true)
      else if (command.action === 'view' && command.value !== null && LAYERS[command.value]) onToggleLayer(LAYERS[command.value].id)
    }
    return () => {
      commandRef.current = () => {}
    }
  }, [session, commandRef, finish, onToggleLayer])

  if (!session) return <div className="kq-center">준비 중…</div>
  const next = room?.queue[0] ? (songOf(room.queue[0].songId) ?? null) : null
  return (
    <KaraokeScreen
      session={session}
      practice={practice}
      layers={layers}
      onToggleLayer={onToggleLayer}
      info={{ roomCode: room?.code ?? null, left: room ? remainingText(room) : null, next, queued: room?.queue.length ?? 0, demo }}
      onFinish={finish}
      fullscreen={fullscreen}
      onToggleFullscreen={onToggleFullscreen}
    />
  )
}


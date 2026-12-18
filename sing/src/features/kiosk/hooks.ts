import { useEffect, useState } from 'react'
import { midiToNoteName, songPitchRange } from '../../core/music'
import type { Song } from '../../core/types'
import { formatTime } from '../sing/viewModes'
import { api, type ScoreBoard, type Tip } from './api'

export function songRange(song: Song): string {
  const { lowMidi, highMidi } = songPitchRange(song)
  return `${midiToNoteName(lowMidi)}~${midiToNoteName(highMidi)}`
}

export function useScores(songId: string | null, refresh = 0): ScoreBoard | null {
  const [board, setBoard] = useState<ScoreBoard | null>(null)
  useEffect(() => {
    if (!songId) return
    let alive = true
    api
      .scores(songId)
      .then((data) => alive && setBoard(data))
      .catch(() => alive && setBoard(null))
    return () => {
      alive = false
    }
  }, [songId, refresh])
  return board
}

export function useTips(songId: string | null, refresh = 0): [Tip[], (tips: Tip[]) => void] {
  const [tips, setTips] = useState<Tip[]>([])
  useEffect(() => {
    if (!songId) return
    let alive = true
    api
      .tips(songId)
      .then((data) => alive && setTips(data))
      .catch(() => alive && setTips([]))
    return () => {
      alive = false
    }
  }, [songId, refresh])
  return [tips, setTips]
}

export function remainingText(state: { mode: 'songs' | 'time'; songsLeft: number | null; secondsLeft: number | null }): string {
  return state.mode === 'songs' ? `${state.songsLeft ?? 0}곡` : formatTime(state.secondsLeft ?? 0)
}

/** 쪽 넘기기(노래방 차트처럼 1~20, 21~40 …) */
export function usePaged<T>(items: readonly T[], size: number): { page: number; pages: number; rows: T[]; setPage: (page: number) => void } {
  const [page, setPage] = useState(0)
  const pages = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(page, pages - 1)
  return { page: current, pages, rows: items.slice(current * size, current * size + size), setPage }
}


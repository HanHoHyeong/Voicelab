import localSongs from 'virtual:local-songs'
import { loadSelectedSongId, saveSelectedSongId } from '../core/storage'
import type { Song } from '../core/types'
import { dawnWalkSong } from './dawnWalkSong'
import { demoSong } from './demoSong'
import { noonRunSong } from './noonRunSong'
import { DEFAULT_REGISTERS, registerFor } from './songBuilder'

/**
 * 발성 구분이 하나도 없는 곡은 더미 곡과 같은 음높이 기준으로 채운다.
 * 하나라도 적혀 있으면 확실한 곳만 골라 적은 곡이라(scripts/import-lyric-sheet.mjs) 빈 음은 그대로 둔다.
 */
export function withRegisters(song: Song): Song {
  if (song.notes.some((note) => note.register)) return song
  return {
    ...song,
    notes: song.notes.map((note) => (note.register ? note : { ...note, register: registerFor(note.midi, DEFAULT_REGISTERS) })),
  }
}

/**
 * 곡 목록. 새 더미 곡은 Song을 내보내는 파일을 이 폴더에 만들고 아래 배열에 더한다.
 * 실제 곡의 가사나 음원은 저장소에 넣지 않는다. 시연할 실제 곡은 scripts/import-lyric-sheet.mjs로
 * git이 무시하는 src/data/local/에 만들고, 개발 서버에서만 목록 맨 앞에 붙는다(빌드에는 없다).
 */
export const SONGS: readonly Song[] = [...localSongs.map(withRegisters), demoSong, dawnWalkSong, noonRunSong]

export function findSong(id: string | null | undefined): Song | null {
  return SONGS.find((song) => song.id === id) ?? null
}

/** 지금 고른 곡. 고른 적이 없거나 목록에서 빠진 곡이면 첫 곡이다. */
export function selectedSong(): Song {
  return findSong(loadSelectedSongId()) ?? SONGS[0]
}

/** 곡을 고른다. 노래 화면과 키 추천이 이 곡을 쓴다. */
export function selectSong(id: string): void {
  if (findSong(id)) saveSelectedSongId(id)
}

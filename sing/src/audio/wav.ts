import { midiToHz, secondsPerBeat } from '../core/music'
import type { Song } from '../core/types'

/**
 * 파일 반주 경로(디코딩 → SoundTouch → 출력)를 검증하기 위한 도구.
 * 실제 MR이 없으므로, 곡의 코드 진행으로 단순한 반주를 계산해 WAV로 만든다.
 */

/** 16비트 PCM WAV로 인코딩한다. 채널들은 길이가 같아야 한다. */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const channelCount = channels.length
  const frames = channels[0]?.length ?? 0
  const bytesPerFrame = channelCount * 2
  const dataSize = frames * bytesPerFrame
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  writeText(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channelCount, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * bytesPerFrame, true)
  view.setUint16(32, bytesPerFrame, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, dataSize, true)
  let offset = 44
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channelCount; channel++) {
      const sample = Math.max(-1, Math.min(channels[channel][frame], 1))
      view.setInt16(offset, Math.round(sample * 32767), true)
      offset += 2
    }
  }
  return buffer
}

/**
 * 시험용 반주를 계산한다(모노). 코드마다 3화음 사인파를 깔고, 박마다 짧은 클릭을 넣는다.
 * 박 클릭이 들어 있어서 파일 재생이 곡 시간과 맞는지 귀로도 확인할 수 있다.
 */
export function renderTestBacking(song: Song, sampleRate = 22050): Float32Array {
  const length = Math.ceil(song.duration * sampleRate)
  const out = new Float32Array(length)
  const fade = Math.round(0.02 * sampleRate)

  for (const chord of song.chords ?? []) {
    const from = Math.round(chord.start * sampleRate)
    const to = Math.min(length, Math.round((chord.start + chord.duration) * sampleRate))
    const third = chord.quality === 'maj' ? 4 : 3
    for (const midi of [chord.root, chord.root + 12, chord.root + 12 + third, chord.root + 19]) {
      const step = (2 * Math.PI * midiToHz(midi)) / sampleRate
      for (let i = from; i < to; i++) {
        const envelope = Math.min(1, (i - from) / fade, (to - i) / fade)
        out[i] += 0.12 * envelope * Math.sin(step * (i - from))
      }
    }
  }

  const beat = secondsPerBeat(song.bpm)
  const clickLength = Math.round(0.03 * sampleRate)
  const clickStep = (2 * Math.PI * 1200) / sampleRate
  for (let n = 0; n * beat < song.duration; n++) {
    const from = Math.round(n * beat * sampleRate)
    const level = n % song.beatsPerBar === 0 ? 0.35 : 0.2
    for (let i = 0; i < clickLength && from + i < length; i++) {
      out[from + i] += level * Math.exp(-i / (clickLength / 5)) * Math.sin(clickStep * i)
    }
  }
  return out
}

/** 시험용 반주 WAV의 Blob 주소를 만든다. 다 쓰면 URL.revokeObjectURL로 놓아 준다. */
export function createTestBackingUrl(song: Song): string {
  const samples = renderTestBacking(song)
  return URL.createObjectURL(new Blob([encodeWav([samples], 22050)], { type: 'audio/wav' }))
}

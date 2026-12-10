import type { Song } from '../core/types'
import { SongTransport } from './songTransport'
import { WebAudioOutput } from './webAudioOutput'

/** Web Audio로 소리를 내는 실제 Transport. 재생 논리는 SongTransport, 소리는 WebAudioOutput이 맡는다. */
export class WebAudioTransport extends SongTransport {
  /** 출력 쪽 부가 정보(출력 레벨, 보고된 출력 지연 등). 오디오 실험실 화면이 쓴다. */
  readonly audio: WebAudioOutput

  constructor(song: Song) {
    const audio = new WebAudioOutput(song)
    super(song, audio)
    this.audio = audio
  }
}

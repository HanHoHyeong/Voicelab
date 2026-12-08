/**
 * 공통 데이터 타입. 모든 기능(노래 화면, 구간 반복, 음역대, 카메라, 오디오)이 이 파일을 기준으로 한다.
 * 시간 단위는 전부 "곡 시간(초)"이고, 음높이는 MIDI 번호(소수 허용, 69 = A4 = 440Hz)다.
 * 곡 데이터의 음높이는 원키 기준이며, 키 변경은 Transport.transpose(반음)로만 표현한다.
 */

/** 발성 구분. 기준 노트에 미리 표기해 두고 화면에서 색으로 구분한다. */
export type Register = 'chest' | 'mix' | 'head' | 'falsetto'

/** 노트에 표기하는 표현 기법. */
export type Technique = 'vibrato' | 'bendUp' | 'bendDown' | 'longTone'

export interface Note {
  /** 시작 시각(초) */
  start: number
  /** 길이(초) */
  duration: number
  /** 원키 기준 MIDI 번호 */
  midi: number
  /** 이 노트에 붙는 가사 음절. 없으면 앞 음절을 끄는 음. */
  lyric?: string
  register?: Register
  techniques?: Technique[]
  /** 셈여림 0(여리게)~1(세게). 없으면 0.6으로 본다. */
  dynamics?: number
}

/** 소절(가사 한 줄). 구간 반복의 기본 단위. */
export interface Phrase {
  id: string
  start: number
  end: number
  text: string
}

export type SectionType = 'intro' | 'verse' | 'prechorus' | 'chorus' | 'bridge' | 'interlude' | 'outro'

/** 곡 구조 구간(1절, 후렴 등). */
export interface Section {
  id: string
  label: string
  type: SectionType
  start: number
  end: number
}

export interface Chord {
  start: number
  duration: number
  /** 근음 MIDI 번호(옥타브 포함) */
  root: number
  quality: 'maj' | 'min'
}

export interface Song {
  id: string
  title: string
  artist: string
  bpm: number
  beatsPerBar: number
  /**
   * 마디가 시작하는 시각(초), 오름차순. 실제 녹음처럼 박이 조금씩 흔들리는 곡에 적는다.
   * 없으면 0초에서 시작하는 bpm 격자로 본다. 박 줄과 카운트인이 이 격자를 따른다.
   */
  bars?: number[]
  /** 곡 전체 길이(초) */
  duration: number
  /** 시작 시각 오름차순 */
  notes: Note[]
  phrases: Phrase[]
  sections: Section[]
  /** 소절 중간에서 숨을 쉬는 시각(초), 오름차순. 소절 끝의 숨은 적지 않는다. */
  breaths?: number[]
  /** 합성 반주용 코드 진행. 실제 MR 파일이 있으면 audio.backingUrl을 쓴다. */
  chords?: Chord[]
  audio?: {
    backingUrl?: string
    guideUrl?: string
  }
  /** 앨범 커버 이미지 주소 */
  coverUrl?: string
}

/** 사용자의 편한 음역대. 저장소(DB 대용)에 보관한다. */
export interface VocalRange {
  /** 편하게 낼 수 있는 최저음(MIDI) */
  lowMidi: number
  /** 진성으로 편하게 낼 수 있는 최고음(MIDI) */
  highMidi: number
  /** 가성 포함 최고음(MIDI). 측정하지 않았으면 없음. */
  falsettoHighMidi?: number
  /** ISO 8601 */
  measuredAt: string
}

export interface KeyRecommendation {
  /** 추천 키 변경량(반음). 음수 = 낮춤. */
  semitones: number
  /** 원키일 때 곡의 최저/최고음 */
  songLowMidi: number
  songHighMidi: number
  /** 추천 키를 적용해도 음역을 벗어나는 반음 수(0이면 전부 들어옴) */
  overflowLow: number
  overflowHigh: number
  /** 사용자에게 보여줄 한 줄 설명 */
  reason: string
}

/**
 * 자세 문제.
 * shoulderRaised 어깨 들림, shoulderRounded 어깨 말림(어깨·가슴이 펴지지 않음),
 * slouch 구부정(상체가 굽음), headForward 거북목, shoulderTilt 어깨 기울어짐
 */
export type PostureIssue = 'shoulderRaised' | 'shoulderRounded' | 'slouch' | 'headForward' | 'shoulderTilt'

export interface PostureStatus {
  /** 사람이 화면에 잡혔는지 */
  detected: boolean
  /** 현재 감지된 문제. 비어 있으면 바른 자세. */
  issues: PostureIssue[]
  /** 0~100 */
  score: number
}

import { useMemo } from 'react'
import { songPitchRange } from '../../core/music'
import { loadVocalRange } from '../../core/storage'
import type { Song } from '../../core/types'
import { rangeText } from '../range/format'
import { recommendKey } from '../range/recommend'
import { KeyStepper, Segmented, Toggle } from './Controls'
import { SongMap } from './SongMap'
import { TRANSPOSE_MAX, TRANSPOSE_MIN } from './session'
import { RATE_OPTIONS, formatRate, formatTime, formatTranspose } from './viewModes'

export interface SingSettings {
  transpose: number
  rate: number
  ignoreOctave: boolean
}

interface SetupScreenProps {
  song: Song
  settings: SingSettings
  onChange: (settings: SingSettings) => void
  /** practice가 true면 구간 반복 설정부터 연다 */
  onStart: (options?: { practice?: boolean; demoVoice?: boolean }) => void
  starting: boolean
  /** 엔진 시작 실패(마이크 권한 거부 등). 없으면 null. */
  error: string | null
}

/**
 * 준비 화면(10차 시안 "2. 준비 화면"). 키 추천을 이 화면에 합쳤다.
 * 곡 지도의 회색 띠가 내 음역이고 띠 밖의 음만 진하게 보인다. 키를 바꾸면 음들이 위아래로 움직인다.
 * 폰은 한 줄로 쌓고, 넓은 화면은 왼쪽에 곡과 지도, 오른쪽에 설정과 버튼을 둔다.
 */
export function SetupScreen({ song, settings, onChange, onStart, starting, error }: SetupScreenProps) {
  const range = useMemo(() => loadVocalRange(), [])
  const recommendation = useMemo(() => (range ? recommendKey(song, range) : null), [song, range])
  const { lowMidi, highMidi } = songPitchRange(song)
  const applied = recommendation !== null && recommendation.semitones === settings.transpose
  const outside = range
    ? song.notes.filter((note) => {
        const sung = note.midi + settings.transpose
        return sung < range.lowMidi || sung > range.highMidi
      }).length
    : 0
  // 내 음역이 있으면 세로축을 고정해 키에 따라 노트가 띠를 넘나드는 것을 보여 주고,
  // 없으면 곡 음역에 딱 맞춰 크게 그린다.
  const mapLow = range ? lowMidi + TRANSPOSE_MIN - 1 : lowMidi + settings.transpose - 2
  const mapHigh = range ? highMidi + TRANSPOSE_MAX + 1 : highMidi + settings.transpose + 2

  return (
    <div className="sing-setup">
      <section className="sing-setup__main" aria-labelledby="sing-setup-title">
        <header className="sing-setup__head">
          <div className="sing-setup__name">
            <h1 id="sing-setup-title">{song.title}</h1>
            <p className="sing-setup__artist">{song.artist}</p>
          </div>
          <a className="sing-button sing-button--small" href="#/songs">
            곡 바꾸기
          </a>
        </header>

        {error && (
          <div className="sing-alert" role="alert">
            <p className="sing-alert__title">마이크를 쓸 수 없습니다</p>
            <button type="button" className="sing-button sing-button--small" onClick={() => onStart({ demoVoice: true })} disabled={starting}>
              데모 목소리로 보기
            </button>
          </div>
        )}

        <SongMap
          song={song}
          lowMidi={mapLow}
          highMidi={mapHigh}
          transpose={settings.transpose}
          band={range}
          label="곡 전체 멜로디"
        />
        {range && (
          <p className="sing-setup__cap">
            {outside === 0 ? (
              `지금 키에서 모든 음이 내 음역(${rangeText(range.lowMidi, range.highMidi)}) 안에 있습니다`
            ) : (
              <>
                <i aria-hidden="true" />
                지금 키에서 내 음역({rangeText(range.lowMidi, range.highMidi)}) 밖의 음 {outside}개
              </>
            )}
          </p>
        )}

        <dl className="sing-facts">
          <div>
            <dt>길이</dt>
            <dd>{formatTime(song.duration)}</dd>
          </div>
          <div>
            <dt>빠르기</dt>
            <dd>{Math.round(song.bpm * settings.rate)} BPM</dd>
          </div>
          <div>
            <dt>음역</dt>
            <dd>{rangeText(lowMidi + settings.transpose, highMidi + settings.transpose)}</dd>
          </div>
          <div>
            <dt>소절</dt>
            <dd>{song.phrases.length}개</dd>
          </div>
        </dl>
      </section>

      <section className="sing-setup__side" aria-label="부르기 설정">
        <div className="sing-lines">
          <KeyStepper value={settings.transpose} onChange={(transpose) => onChange({ ...settings, transpose })} showLabel />
          {recommendation && range ? (
            <div className="sing-field">
              <span className="sing-setup__rec">추천 키 {formatTranspose(recommendation.semitones)}</span>
              <button
                type="button"
                className="sing-button sing-button--small"
                disabled={applied}
                onClick={() => onChange({ ...settings, transpose: recommendation.semitones })}
              >
                {applied ? '적용됨' : '추천 키 적용'}
              </button>
            </div>
          ) : (
            <div className="sing-field">
              <span className="sing-field__label">추천 키</span>
              <a className="sing-button sing-button--small" href="#/range">
                음역 테스트
              </a>
            </div>
          )}
          <Segmented
            label="속도"
            showLabel
            value={settings.rate}
            onChange={(rate) => onChange({ ...settings, rate })}
            options={RATE_OPTIONS.map((value) => ({ value, label: formatRate(value) }))}
          />
          <Toggle
            pressed={settings.ignoreOctave}
            onChange={(ignoreOctave) => onChange({ ...settings, ignoreOctave })}
            title="한 옥타브 낮추거나 높여 불러도 맞은 것으로 봅니다"
          >
            옥타브 무시
          </Toggle>
        </div>

        <div className="sing-setup__acts">
          <button type="button" className="sing-button sing-button--primary" onClick={() => onStart()} disabled={starting}>
            {starting ? '준비 중' : '노래 시작'}
          </button>
          <button type="button" className="sing-button" onClick={() => onStart({ practice: true })} disabled={starting}>
            구간 연습
          </button>
        </div>
      </section>
    </div>
  )
}

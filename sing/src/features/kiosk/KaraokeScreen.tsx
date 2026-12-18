import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Song } from '../../core/types'
import { noteIndexRange } from '../sing/judge'
import { useFrame, useHud } from '../sing/hooks'
import { buildLyricLine, phraseIndexAt, type LyricToken } from '../sing/lyrics'
import type { SingSession } from '../sing/session'
import { StageCanvas } from '../sing/StageCanvas'
import { GRADE_LABELS, formatTime, formatTranspose } from '../sing/viewModes'
import { Backdrop } from './Backdrop'
import { songNumber } from './catalog'
import { expressionMarks, registerMarks, sheetOf, tipsFor, type SyllableMarks } from './sheet'
import { LAYERS, layersLabel, type LayerId, type Layers } from './views'

const COUNT_FROM = 4

interface KaraokeScreenProps {
  session: SingSession
  /** 소절 집중연습이면 그 소절 번호 */
  practice: number | null
  layers: Layers
  onToggleLayer: (id: LayerId) => void
  info: { roomCode: string | null; left: string | null; next: Song | null; queued: number; demo: boolean }
  onFinish: (stopped: boolean) => void
  fullscreen: boolean
  onToggleFullscreen: () => void
}

/**
 * 노래방 노래 화면. 배경 영상 위에 가사 두 줄(위는 왼쪽, 아래는 오른쪽)을 번갈아 띄우고, 부르는 만큼 색이 채워진다.
 * 가사·음정·표현·발성 네 층을 따로 켜고 끈다(1~4 키, 아래 조작 막대, 리모컨).
 */
export function KaraokeScreen({ session, practice, layers, onToggleLayer, info, onFinish, fullscreen, onToggleFullscreen }: KaraokeScreenProps) {
  const { song } = session
  const hud = useHud(session)
  const [count, setCount] = useState<number | null>(practice === null ? COUNT_FROM : null)
  const [controls, setControls] = useState(true)
  const [legend, setLegend] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const hideTimer = useRef(0)
  const firstLayers = useRef(true)

  // 노래방 영상처럼 곡 구간(1절·후렴…)이 바뀔 때마다 배경 장면을 바꾼다
  const [sectionIndex, setSectionIndex] = useState(0)
  const sectionRef = useRef(0)
  useFrame(() => {
    session.update()
    const now = session.engine.transport.now()
    let next = 0
    song.sections.forEach((section, i) => {
      if (now >= section.start) next = i
    })
    if (next !== sectionRef.current) {
      sectionRef.current = next
      setSectionIndex(next)
    }
  })

  // 반주 시작 전 4박 세기(노래방처럼 점 넷이 하나씩 꺼진다)
  useEffect(() => {
    if (count === null) return
    const beat = 60 / Math.max(40, song.bpm)
    const timer = window.setTimeout(
      () => {
        if (count > 1) setCount(count - 1)
        else {
          setCount(null)
          session.play()
        }
      },
      Math.min(1000, beat * 1000),
    )
    return () => window.clearTimeout(timer)
  }, [count, session, song.bpm])

  useEffect(() => {
    if (hud.ended) onFinish(false)
  }, [hud.ended, onFinish])

  // 층을 켜고 끄면 가운데에 지금 보이는 것을 잠깐 알려 준다
  const label = layersLabel(layers)
  useEffect(() => {
    if (firstLayers.current) {
      firstLayers.current = false
      return
    }
    const show = window.setTimeout(() => setToast(label), 0)
    const hide = window.setTimeout(() => setToast(null), 1500)
    return () => {
      window.clearTimeout(show)
      window.clearTimeout(hide)
    }
  }, [label])

  const poke = useCallback(() => {
    setControls(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setControls(false), 4000)
  }, [])
  useEffect(() => {
    hideTimer.current = window.setTimeout(() => setControls(false), 4000)
    return () => window.clearTimeout(hideTimer.current)
  }, [])

  const playing = hud.transportState === 'playing'
  const togglePlay = useCallback(() => {
    if (count !== null) {
      setCount(null)
      session.play()
      return
    }
    session.togglePlay()
  }, [count, session])
  const restart = useCallback(() => {
    session.restart()
    if (session.getSnapshot().loop) session.play()
    else setCount(COUNT_FROM)
  }, [session])
  const loopHere = useCallback(() => {
    const index = Math.min(song.phrases.length - 1, phraseIndexAt(song.phrases, session.engine.transport.now()))
    const phrase = song.phrases[index]
    if (!phrase) return
    session.startLoop({ start: phrase.start, end: phrase.end, label: `소절 ${index + 1}`, countInBeats: 4, repeat: 3 })
  }, [session, song.phrases])

  // 키보드: Space 재생/멈춤, R 처음부터, [ ] 키, - = 템포, 1~4 층 켜고 끄기, H 읽는 법, L 지금 소절 반복, F 전체화면, Esc 끄기
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      poke()
      const key = event.key.toLowerCase()
      const layer = LAYERS.find((item) => item.key === key)
      if (event.code === 'Space') {
        event.preventDefault()
        togglePlay()
      } else if (layer) onToggleLayer(layer.id)
      else if (key === 'r') restart()
      else if (key === '[') session.setTranspose(hud.transpose - 1)
      else if (key === ']') session.setTranspose(hud.transpose + 1)
      else if (key === '-') session.setRate(Math.max(0.7, Math.round((hud.rate - 0.05) * 100) / 100))
      else if (key === '=') session.setRate(Math.min(1.3, Math.round((hud.rate + 0.05) * 100) / 100))
      else if (key === 'l') loopHere()
      else if (key === 'h') setLegend((open) => !open)
      else if (key === 'f') onToggleFullscreen()
      else if (key === 'escape') onFinish(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [poke, togglePlay, restart, onToggleLayer, session, hud.transpose, hud.rate, loopHere, onToggleFullscreen, onFinish])

  const stageView = useMemo(() => ({ hints: layers.expression || layers.register, syllables: !layers.lyrics }), [layers.expression, layers.register, layers.lyrics])

  return (
    <div className="ks" data-pitch={layers.pitch || undefined} data-controls={controls || !playing || undefined} onPointerMove={poke} onPointerDown={poke}>
      <Backdrop songId={song.id} dim={0.08} shift={sectionIndex} />

      <header className="ks-top">
        <p className="ks-now">
          <span className="ks-now__tag">{practice === null ? '현재곡' : '집중연습'}</span>
          <span className="ks-now__num">{songNumber(song.id)}</span>
          <b>{song.title}</b>
          <span className="ks-now__artist">{song.artist}</span>
        </p>
        <div className="ks-score" aria-live="polite">
          <span className="ks-score__label">SCORE</span>
          <span className="ks-score__num">{hud.score === null ? '–' : hud.score.toFixed(1)}</span>
          <span className="ks-score__pop" key={hud.pop?.seq ?? 0} data-grade={hud.pop?.grade}>
            {hud.pop ? GRADE_LABELS[hud.pop.grade] : ''}
          </span>
          {hud.combo >= 3 && (
            <span className="ks-score__combo">
              <b>{hud.combo}</b> COMBO
            </span>
          )}
        </div>
        <div className="ks-room">
          {info.roomCode && <span>방 {info.roomCode}</span>}
          {info.left && (
            <span>
              남은 <b>{info.left}</b>
            </span>
          )}
          <span>
            예약 <b>{String(info.queued).padStart(3, '0')}</b>곡
          </span>
        </div>
      </header>

      {/* 지금 켜진 층: 늘 보이는 작은 표시 */}
      <div className="ks-layerbar" aria-label={`보이는 것: ${label}`}>
        {LAYERS.map((layer) => (
          <span key={layer.id} data-on={layers[layer.id] || undefined}>
            {layer.label}
          </span>
        ))}
      </div>

      {hud.loop && (
        <p className="ks-loop">
          {hud.loop.label} 반복 · {hud.loopRound}/{hud.loop.repeat ?? '∞'}회
          {hud.loopRounds.length > 0 && <span> · 지난 회차 {hud.loopRounds.map((round) => Math.round(round.score)).join(' → ')}점</span>}
        </p>
      )}

      {layers.pitch && (
        <div className="ks-pitch">
          <StageCanvas session={session} view={stageView} />
        </div>
      )}

      <KaraokeLyrics session={session} count={count} layers={layers} />

      {info.next && practice === null && (
        <p className="ks-next">
          다음 곡 <b>{songNumber(info.next.id)}</b> {info.next.title}
        </p>
      )}
      {info.demo && <p className="ks-demo">데모 목소리로 채점 중 (마이크 없음)</p>}

      {hud.loopDone && (
        <div className="ks-loopdone">
          <p>
            {hud.loop?.label} 연습 끝 · {hud.loopRounds.map((round) => Math.round(round.score)).join(' → ')}점
          </p>
          <div className="kq-row">
            <button type="button" className="kq-btn kq-btn--primary" onClick={() => session.replayLoop()}>
              한 번 더
            </button>
            <button type="button" className="kq-btn" onClick={() => (practice === null ? session.clearLoop(true) : onFinish(true))}>
              {practice === null ? '이어서 부르기' : '돌아가기'}
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="ks-viewtoast" role="status">
          <b>{toast}</b>
          <span>1~4 키로 가사·음정·표현·발성을 켜고 꺼요</span>
        </div>
      )}

      {legend && <Legend layers={layers} hasSheet={sheetOf(song) !== null} onClose={() => setLegend(false)} />}

      <footer className="ks-dock" aria-label="노래 조작">
        <div className="ks-dock__group">
          <button type="button" className="ks-ctl ks-ctl--main" onClick={togglePlay} aria-label={playing ? '일시정지' : '재생'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <button type="button" className="ks-ctl" onClick={restart}>
            처음부터
          </button>
          <button type="button" className="ks-ctl" onClick={loopHere}>
            이 소절 반복
          </button>
        </div>
        <div className="ks-dock__group" aria-label="키와 템포">
          <span className="ks-dock__label">키</span>
          <button type="button" className="ks-ctl ks-ctl--sq" onClick={() => session.setTranspose(hud.transpose - 1)} aria-label="키 내리기">
            ♭
          </button>
          <b className="ks-dock__value">{formatTranspose(hud.transpose)}</b>
          <button type="button" className="ks-ctl ks-ctl--sq" onClick={() => session.setTranspose(hud.transpose + 1)} aria-label="키 올리기">
            ♯
          </button>
          <span className="ks-dock__label">템포</span>
          <button type="button" className="ks-ctl ks-ctl--sq" onClick={() => session.setRate(Math.max(0.7, Math.round((hud.rate - 0.05) * 100) / 100))} aria-label="느리게">
            −
          </button>
          <b className="ks-dock__value">{Math.round(hud.rate * 100)}%</b>
          <button type="button" className="ks-ctl ks-ctl--sq" onClick={() => session.setRate(Math.min(1.3, Math.round((hud.rate + 0.05) * 100) / 100))} aria-label="빠르게">
            +
          </button>
        </div>
        <LayerSwitches layers={layers} onToggle={onToggleLayer} />
        <div className="ks-dock__group">
          <button type="button" className="ks-ctl" onClick={() => setLegend((open) => !open)} aria-pressed={legend}>
            읽는 법
          </button>
          <button type="button" className="ks-ctl" onClick={onToggleFullscreen}>
            {fullscreen ? '창 모드' : '전체 화면'}
          </button>
          <button type="button" className="ks-ctl ks-ctl--stop" onClick={() => onFinish(true)}>
            {practice === null ? '취소' : '그만'}
          </button>
        </div>
      </footer>
      <ProgressLine session={session} />
    </div>
  )
}

/** 가사·음정·표현·발성 켜고 끄는 스위치 넷 */
export function LayerSwitches({ layers, onToggle, big = false }: { layers: Layers; onToggle: (id: LayerId) => void; big?: boolean }) {
  return (
    <div className={big ? 'ks-switches ks-switches--big' : 'ks-switches'} role="group" aria-label="보이는 것 켜고 끄기">
      {LAYERS.map((layer) => (
        <button key={layer.id} type="button" className="ks-switch" data-layer={layer.id} aria-pressed={layers[layer.id]} onClick={() => onToggle(layer.id)} title={`${layer.summary} (단축키 ${layer.key})`}>
          <LayerIcon id={layer.id} />
          <span className="ks-switch__label">{layer.label}</span>
          <span className="ks-switch__state">{layers[layer.id] ? 'ON' : 'OFF'}</span>
          {big && <small>{layer.summary}</small>}
        </button>
      ))}
    </div>
  )
}

function LayerIcon({ id }: { id: LayerId }) {
  return (
    <svg className="ks-layericon" viewBox="0 0 24 24" aria-hidden="true">
      {id === 'lyrics' && <text x="12" y="17" textAnchor="middle" fontSize="15" fontWeight="800" fill="currentColor">가</text>}
      {id === 'pitch' && (
        <g fill="currentColor">
          <rect x="2" y="14" width="7" height="3" rx="1.5" />
          <rect x="9" y="9" width="6" height="3" rx="1.5" />
          <rect x="15" y="5" width="7" height="3" rx="1.5" />
        </g>
      )}
      {id === 'expression' && <path d="M3 15c3-6 5-6 7 0s4 6 7 0 3-3 4-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}
      {id === 'register' && (
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="9" width="18" height="6" rx="3" />
          <path d="M6 6h12" strokeDasharray="2 2" />
        </g>
      )}
    </svg>
  )
}

function Legend({ layers, hasSheet, onClose }: { layers: Layers; hasSheet: boolean; onClose: () => void }) {
  return (
    <div className="ks-legend" role="dialog" aria-label="읽는 법">
      <header>
        <b>읽는 법</b>
        <button type="button" className="ks-ctl" onClick={onClose}>
          닫기
        </button>
      </header>
      <ul>
        <li>
          <span className="ks-lg ks-lg--fill">가사</span>
              <span>부른 만큼 청록으로 채워져요</span>
            </li>
        {!layers.lyrics && (
          <li>
            <span className="ks-lg ks-lg--blank" />
              <span>가사를 끄면 음절 자리만 남아요. 외워서 불러 보세요</span>
            </li>
        )}
        {layers.pitch && (
          <li>
            <span className="ks-lg ks-lg--bar" />
              <span>음 하나. 위로 갈수록 높고 길수록 오래 끌어요. 흰 선이 내 목소리</span>
            </li>
        )}
        {layers.expression && (
          <>
            <li>
              <span className="ks-lg ks-lg--strong" />
              <span>글자 밑 노란 막대가 두꺼울수록 <b>세게</b>, 얇을수록 여리게</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--pron">벼리</span>
              <span>글자 위 노란 글씨는 <b>발음</b>. 적힌 대로 소리 내요</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--accent">강조</span>
              <span>분홍 딱지는 <b>강조</b>(또렷하게, 세게, 점점 세게). 분홍 쐐기 밑줄은 점점 세게·여리게</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--care">호흡 50%</span>
              <span>파란 딱지는 호흡·힘 조절</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--mark">〰 떨기</span>
              <span>흰 딱지는 떨기·이어서·끊어서·끝까지 같은 기법. 흰 밑줄은 길게 끌기</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--breath">V</span>
              <span>숨 쉬는 곳, <span className="ks-lg ks-lg--breath">’</span> 잠깐 끊기</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--memo">메모</span>
              <span>가사 위 말풍선은 그 줄의 코치 메모</span>
            </li>
            {hasSheet && (
              <li>
                <span className="ks-lg ks-lg--dim">흐림</span>
              <span>흐린 표시는 원곡 분석으로 보탠 것, 진한 것은 코치가 적은 것</span>
            </li>
            )}
          </>
        )}
        {layers.register && (
          <>
            <li>
              <span className="ks-lg ks-lg--falsetto">가성</span>
              <span>보라 윗줄은 가성으로 부르는 곳</span>
            </li>
            <li>
              <span className="ks-lg ks-lg--head" />
              <span>노란 점선 윗줄은 두성 구역(높은 음을 길게 끄는 곳)</span>
            </li>
          </>
        )}
      </ul>
      <p className="kq-muted kq-small">1 가사 · 2 음정 · 3 표현 · 4 발성 키로 켜고 꺼요. 16가지 조합 모두 돼요</p>
    </div>
  )
}

function ProgressLine({ session }: { session: SingSession }) {
  const barRef = useRef<HTMLDivElement>(null)
  const timeRef = useRef<HTMLSpanElement>(null)
  const last = useRef(-1)
  useFrame(() => {
    const now = session.engine.transport.now()
    if (barRef.current) barRef.current.style.transform = `scaleX(${Math.min(1, now / session.song.duration)})`
    const whole = Math.floor(now)
    if (whole !== last.current && timeRef.current) {
      last.current = whole
      timeRef.current.textContent = `${formatTime(now)} / ${formatTime(session.song.duration)}`
    }
  })
  return (
    <div className="ks-progress">
      <div className="ks-progress__bar" ref={barRef} />
      <span className="ks-progress__time" ref={timeRef} />
    </div>
  )
}

/**
 * 가사 두 줄. 짝수 소절은 위(왼쪽 정렬), 홀수 소절은 아래(오른쪽 정렬)에 두어 다음 줄이 미리 보인다.
 * 음절마다 위 덮개의 너비(--fill)를 매 프레임 바꿔 부른 만큼 색이 채워진다.
 */
function KaraokeLyrics({ session, count, layers }: { session: SingSession; count: number | null; layers: Layers }) {
  const { song } = session
  const lines = useMemo(() => song.phrases.map((phrase) => buildLyricLine(phrase, song.notes, song.breaths ?? [])), [song])
  const expression = useMemo(() => expressionMarks(song), [song])
  const registers = useMemo(() => registerMarks(song), [song])
  // 음표 번호 → 음절 번호(가사가 붙은 몇 번째 음표인지)
  const syllableOf = useMemo(() => {
    const map = new Map<number, number>()
    let k = -1
    song.notes.forEach((note, i) => {
      if (note.lyric) map.set(i, ++k)
    })
    return map
  }, [song])
  const [index, setIndex] = useState(0)
  const shown = useRef(0)
  const boxRef = useRef<HTMLDivElement>(null)

  useFrame(() => {
    const now = session.engine.transport.now()
    const range = session.engine.transport.getLoop()
    const lookup = range ? Math.max(range.start, Math.min(now, range.end - 0.001)) : now
    const next = phraseIndexAt(song.phrases, lookup)
    if (next !== shown.current) {
      shown.current = next
      setIndex(next)
    }
    const box = boxRef.current
    if (!box) return
    box.querySelectorAll<HTMLElement>('.ks-line[data-active] [data-start]').forEach((element) => {
      const start = Number(element.dataset.start)
      const end = Number(element.dataset.end)
      const progress = Math.max(0, Math.min(1, (now - start) / Math.max(0.01, end - start)))
      const value = `${(progress * 100).toFixed(1)}%`
      if (element.style.getPropertyValue('--fill') !== value) element.style.setProperty('--fill', value)
    })
  })

  const top = index % 2 === 0 ? index : index + 1
  const bottom = index % 2 === 1 ? index : index + 1

  const renderLine = (phraseIndex: number, slot: 'top' | 'bottom') => {
    const phrase = song.phrases[phraseIndex]
    const tokens = lines[phraseIndex] ?? []
    const active = phraseIndex === index
    let tips: { value: string; coach: boolean }[] = []
    if (layers.expression && phrase) {
      const [from, to] = noteIndexRange(song.notes, phrase.start, phrase.end)
      const syllables = [...Array(to - from).keys()].map((i) => syllableOf.get(from + i)).filter((k): k is number => k !== undefined)
      if (syllables.length > 0) tips = tipsFor(song, syllables[0], syllables[syllables.length - 1])
    }
    return (
      <div className={`ks-line ks-line--${slot}`} data-active={active || undefined} data-done={phraseIndex < index || undefined} key={`${slot}-${phraseIndex}`}>
        {tips.length > 0 && (
          <p className="ks-memo" data-coach={tips[0].coach || undefined}>
            {tips.map((tip) => tip.value).join(' · ')}
          </p>
        )}
        {active && count !== null && (
          <span className="ks-dots" aria-label={`${count}박 뒤 시작`}>
            {Array.from({ length: COUNT_FROM }, (_, i) => (
              <i key={i} data-on={i < count || undefined} />
            ))}
          </span>
        )}
        <p className="ks-line__text" lang="ko" data-lyrics={layers.lyrics || undefined}>
          {phrase
            ? tokens.map((token, i) => {
                const k = token.noteIndex === null ? undefined : syllableOf.get(token.noteIndex)
                return (
                  <Syllable
                    key={i}
                    token={token}
                    marks={layers.expression && k !== undefined ? expression[k] : null}
                    register={layers.register && k !== undefined ? registers[k] : null}
                    previousRegister={layers.register && k !== undefined && k > 0 ? registers[k - 1] : null}
                    nextRegister={layers.register && k !== undefined ? registers[k + 1] : null}
                  />
                )
              })
            : ' '}
        </p>
      </div>
    )
  }

  return (
    <div className="ks-lyrics" ref={boxRef} data-expression={layers.expression || undefined} data-register={layers.register || undefined}>
      {renderLine(top, 'top')}
      {renderLine(bottom, 'bottom')}
    </div>
  )
}

type Reg = { falsetto: boolean; head: boolean } | null

function Syllable({ token, marks, register, previousRegister, nextRegister }: { token: LyricToken; marks: SyllableMarks | null; register: Reg; previousRegister: Reg; nextRegister: Reg }) {
  if (token.noteIndex === null) return <span className="ks-space"> </span>
  const spans = marks?.spans ?? []
  return (
    <span
      className="ks-syl"
      data-start={token.start}
      data-end={token.end}
      data-accent={marks?.accent || undefined}
      data-falsetto={register?.falsetto || undefined}
      data-falsetto-first={register?.falsetto && !previousRegister?.falsetto ? true : undefined}
      data-falsetto-last={register?.falsetto && !nextRegister?.falsetto ? true : undefined}
      data-head={register?.head && !register.falsetto ? true : undefined}
      style={marks ? ({ ['--strength' as string]: marks.strength.toFixed(2) } as React.CSSProperties) : undefined}
    >
      {marks && marks.strength > 0.02 && <span className="ks-syl__hl" aria-hidden="true" />}
      {(marks?.pron || (marks?.chips.length ?? 0) > 0 || register?.falsetto) && (
        <span className="ks-syl__top">
          {marks?.chips.map((chip, i) => (
            <i key={i} className="ks-chip" data-kind={chip.kind} data-dim={!chip.coach || undefined}>
              {chip.text}
            </i>
          ))}
          {register?.falsetto && !previousRegister?.falsetto && (
            <i className="ks-chip" data-kind="falsetto">
              가성
            </i>
          )}
          {marks?.pron && (
            <b className="ks-pron" data-dim={!marks.pron.coach || undefined}>
              {marks.pron.text}
            </b>
          )}
        </span>
      )}
      {spans.map((span, i) => (
        <span key={i} className="ks-span" data-kind={span.kind} data-first={span.first || undefined} data-last={span.last || undefined} data-dim={!span.coach || undefined} aria-hidden="true" />
      ))}
      <span className="ks-syl__base">{token.text}</span>
      <span className="ks-syl__fill" aria-hidden="true">
        {token.text}
      </span>
      {(marks?.breathAfter || (marks === null ? false : token.breathAfter)) && (
        <span className="ks-breath" aria-label="숨">
          V
        </span>
      )}
      {marks?.pauseAfter && !marks.breathAfter && (
        <span className="ks-breath" aria-label="잠깐 끊기">
          ’
        </span>
      )}
    </span>
  )
}

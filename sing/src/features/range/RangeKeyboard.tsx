import { midiToNoteName } from '../../core/music'

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10])

/*
 * 그림 단위(10차 시안과 같다). 흰 건반 20, 검은 건반 12. 세로 100 가운데 위 12는 들리는 음 표시,
 * 건반은 12~84, 그 아래 90~96이 음역 막대 자리다. 가로로만 늘어나게 그린다(preserveAspectRatio="none").
 */
const WHITE_WIDTH = 20
const BLACK_WIDTH = 12
const KEY_TOP = 12
const WHITE_HEIGHT = 72
const BLACK_HEIGHT = 44
const BAR_TOP = 90
const BAR_HEIGHT = 6
const HEARD_TOP = 2
const HEARD_WIDTH = 8
const HEARD_HEIGHT = 6
const VIEW_HEIGHT = 100

function isBlack(midi: number): boolean {
  return BLACK_PITCH_CLASSES.has(((midi % 12) + 12) % 12)
}

interface Props {
  /** 진성 음역(편한 최저음~진성 최고음). 아직 없으면 생략. */
  lowMidi?: number | null
  highMidi?: number | null
  /** 가성 최고음. highMidi보다 높은 부분만 옅은 막대로 잇는다. */
  falsettoHighMidi?: number | null
  /** 지금 측정 중인 기준음(글자색으로 채운다) */
  targetMidi?: number | null
  /** 지금 들리는 목소리(건반 위의 작은 표시) */
  heardMidi?: number | null
}

/**
 * 건반 위에 음역을 보여 준다. 진성 음역은 건반 아래 진한 막대, 가성은 이어지는 옅은 막대다(10차 시안).
 * 기본 범위는 C2~C6이고, 값이 벗어나면 옥타브 단위로 넓힌다.
 */
export default function RangeKeyboard({ lowMidi, highMidi, falsettoHighMidi, targetMidi, heardMidi }: Props) {
  const values = [lowMidi, highMidi, falsettoHighMidi, targetMidi].filter((v): v is number => typeof v === 'number')
  const from = Math.min(36, ...values.map((v) => Math.floor(v / 12) * 12))
  const to = Math.max(84, ...values.map((v) => Math.ceil(v / 12) * 12))

  const keys: { midi: number; black: boolean; x: number }[] = []
  let whiteIndex = 0
  for (let midi = from; midi <= to; midi++) {
    if (isBlack(midi)) {
      keys.push({ midi, black: true, x: whiteIndex * WHITE_WIDTH - BLACK_WIDTH / 2 })
    } else {
      keys.push({ midi, black: false, x: whiteIndex * WHITE_WIDTH })
      whiteIndex++
    }
  }
  const width = whiteIndex * WHITE_WIDTH
  const keyAt = (midi: number) => keys.find((key) => key.midi === midi)
  const keyWidth = (key: { black: boolean }) => (key.black ? BLACK_WIDTH : WHITE_WIDTH)
  const left = (midi: number) => keyAt(midi)?.x ?? 0
  const right = (midi: number) => {
    const key = keyAt(midi)
    return key ? key.x + keyWidth(key) : 0
  }

  const chest = typeof lowMidi === 'number' && typeof highMidi === 'number' ? { low: lowMidi, high: highMidi } : null
  const falsetto = chest && typeof falsettoHighMidi === 'number' && falsettoHighMidi > chest.high ? falsettoHighMidi : null
  const heard = typeof heardMidi === 'number' ? keyAt(Math.round(heardMidi)) : undefined

  const keyClass = (key: { midi: number; black: boolean }) =>
    `range-key ${key.midi === targetMidi ? 'range-key--target' : key.black ? 'range-key--black' : 'range-key--white'}`

  const label = chest ? `음역 ${midiToNoteName(chest.low)}부터 ${midiToNoteName(chest.high)}까지` : '건반'

  return (
    <div className="range-keyboard">
      <svg viewBox={`0 0 ${width} ${VIEW_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={label}>
        {keys
          .filter((key) => !key.black)
          .map((key) => (
            <rect key={key.midi} className={keyClass(key)} x={key.x} y={KEY_TOP} width={WHITE_WIDTH} height={WHITE_HEIGHT} />
          ))}
        {keys
          .filter((key) => key.black)
          .map((key) => (
            <rect key={key.midi} className={keyClass(key)} x={key.x} y={KEY_TOP} width={BLACK_WIDTH} height={BLACK_HEIGHT} />
          ))}
        {chest && (
          <rect
            className="range-keyboard__chest"
            x={left(chest.low)}
            y={BAR_TOP}
            width={Math.max(0, right(chest.high) - left(chest.low))}
            height={BAR_HEIGHT}
          />
        )}
        {chest && falsetto !== null && (
          <rect
            className="range-keyboard__falsetto"
            x={right(chest.high)}
            y={BAR_TOP}
            width={Math.max(0, right(falsetto) - right(chest.high))}
            height={BAR_HEIGHT}
          />
        )}
        {heard && (
          <rect
            className="range-keyboard__heard"
            x={heard.x + keyWidth(heard) / 2 - HEARD_WIDTH / 2}
            y={HEARD_TOP}
            width={HEARD_WIDTH}
            height={HEARD_HEIGHT}
          />
        )}
      </svg>
      <div className="range-keyboard__labels" aria-hidden="true">
        {keys
          .filter((key) => key.midi % 12 === 0)
          .map((key) => (
            <span key={key.midi} style={{ left: `${(key.x / width) * 100}%` }}>
              {midiToNoteName(key.midi)}
            </span>
          ))}
      </div>
    </div>
  )
}

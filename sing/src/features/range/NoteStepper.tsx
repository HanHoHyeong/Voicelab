import { midiToNoteName } from '../../core/music'

interface Props {
  /** 보조 기술에 읽어 줄 이름(예: "편한 최저음") */
  label: string
  midi: number
  onShift: (delta: number) => void
}

/** − 음이름 +. 반음씩 움직인다(시작음, 측정 결과의 세 음) */
export default function NoteStepper({ label, midi, onShift }: Props) {
  return (
    <span className="range-stepper">
      <button type="button" className="range-btn range-btn--step" aria-label={`${label} 반음 내리기`} onClick={() => onShift(-1)}>
        −
      </button>
      <output className="range-stepper__note">{midiToNoteName(midi)}</output>
      <button type="button" className="range-btn range-btn--step" aria-label={`${label} 반음 올리기`} onClick={() => onShift(1)}>
        +
      </button>
    </span>
  )
}

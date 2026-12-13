import type { ReactNode } from 'react'
import { Icon } from './Icon'
import { TRANSPOSE_MAX, TRANSPOSE_MIN } from './session'
import { formatTranspose } from './viewModes'

interface SegmentedProps<T> {
  label: string
  options: { value: T; label: string; title?: string }[]
  value: T
  onChange: (value: T) => void
  /** 이름을 화면에도 보여 줄지(기본은 보조 기술에만) */
  showLabel?: boolean
}

/** 여러 값 중 하나를 고르는 버튼 묶음 */
export function Segmented<T extends string | number | null>({ label, options, value, onChange, showLabel }: SegmentedProps<T>) {
  return (
    <div className="sing-field">
      {showLabel && <span className="sing-field__label">{label}</span>}
      <div className="sing-segmented" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            className="sing-segmented__item"
            aria-pressed={option.value === value}
            title={option.title}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

interface KeyStepperProps {
  value: number
  onChange: (value: number) => void
  showLabel?: boolean
}

/** 키(반음) 올림·내림 */
export function KeyStepper({ value, onChange, showLabel }: KeyStepperProps) {
  return (
    <div className="sing-field">
      {showLabel && <span className="sing-field__label">키</span>}
      <div className="sing-stepper" role="group" aria-label="키">
        <button type="button" className="sing-button sing-button--icon" onClick={() => onChange(value - 1)} disabled={value <= TRANSPOSE_MIN} aria-label="키 내리기">
          <Icon name="minus" />
        </button>
        <output className="sing-stepper__value" aria-live="polite">
          <span className="sing-visually-hidden">현재 키 </span>
          {formatTranspose(value)}
        </output>
        <button type="button" className="sing-button sing-button--icon" onClick={() => onChange(value + 1)} disabled={value >= TRANSPOSE_MAX} aria-label="키 올리기">
          <Icon name="plus" />
        </button>
      </div>
    </div>
  )
}

interface ToggleProps {
  pressed: boolean
  onChange: (pressed: boolean) => void
  children: ReactNode
  title?: string
}

export function Toggle({ pressed, onChange, children, title }: ToggleProps) {
  return (
    <button type="button" className="sing-button sing-button--toggle" aria-pressed={pressed} title={title} onClick={() => onChange(!pressed)}>
      {children}
    </button>
  )
}

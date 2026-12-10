import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'

interface SheetProps {
  title: string
  /** 없으면 닫기 버튼을 두지 않는다(반복 끝 창) */
  onClose?: () => void
  className?: string
  children: ReactNode
}

/**
 * 노래 화면의 창(설정, 구간 반복, 반복 끝). 떠 있는 면에 1px 테두리이고,
 * 폰에서는 아래에서 올라오고 컴퓨터·부스에서는 오른쪽에서 나온다. 뒤를 가리는 막은 부르는 쪽이 둔다.
 */
export function Sheet({ title, onClose, className, children }: SheetProps) {
  const titleId = useId()
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    sheetRef.current?.focus()
  }, [])

  return (
    <div
      className={className ? `sing-sheet ${className}` : 'sing-sheet'}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      ref={sheetRef}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && onClose) onClose()
      }}
    >
      <header className="sing-sheet__head">
        <h2 id={titleId}>{title}</h2>
        {onClose && (
          <button type="button" className="sing-button sing-button--icon" onClick={onClose} aria-label="닫기">
            <Icon name="close" />
          </button>
        )}
      </header>
      {children}
    </div>
  )
}

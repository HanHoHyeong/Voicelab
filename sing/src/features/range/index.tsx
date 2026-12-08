import { useEffect, useRef, useState } from 'react'
import { loadVocalRange, saveVocalRange } from '../../core/storage'
import type { VocalRange } from '../../core/types'
import { appendRangeHistory, loadRangeHistory } from './history'
import type { RangeHistorySource } from './history'
import MyRange from './MyRange'
import RangeKeyboard from './RangeKeyboard'
import RangeResult from './RangeResult'
import RangeTest from './RangeTest'
import { ReferenceTone } from './referenceTone'
import './range.css'

type View = 'mine' | 'test' | 'edit'

/** 음역대 메뉴: 내 음역과 음역 테스트(10차 시안). 저장된 음역대가 없으면 테스트를 먼저 권한다. */
export default function RangePage() {
  const [range, setRange] = useState<VocalRange | null>(loadVocalRange)
  const [history, setHistory] = useState(() => loadRangeHistory())
  const [view, setView] = useState<View>('mine')
  /** 직접 수정 화면의 "들어보기"용 기준음. 처음 누를 때 만든다. */
  const toneRef = useRef<ReferenceTone | null>(null)

  useEffect(() => {
    return () => {
      toneRef.current?.dispose()
      toneRef.current = null
    }
  }, [])

  function preview(midi: number) {
    toneRef.current ??= new ReferenceTone()
    toneRef.current.play({ midi, voice: 'chest', durationMs: 900 })
  }

  function save(next: VocalRange, source: RangeHistorySource) {
    saveVocalRange(next)
    setHistory(appendRangeHistory(next, source))
    setRange(next)
    setView('mine')
  }

  if (view === 'test') {
    return <RangeTest savedRange={range} onSave={save} onCancel={() => setView('mine')} />
  }

  if (view === 'edit' && range) {
    return (
      <section className="range-page">
        <RangeResult
          initial={range}
          fromTest={false}
          onPreview={preview}
          onSave={save}
          onRetest={() => setView('test')}
          onCancel={() => setView('mine')}
        />
      </section>
    )
  }

  if (!range) {
    return (
      <section className="range-page range-empty">
        <div className="range-empty__body">
          <h1 className="range-headline">내 음역대를 먼저 알려 주세요</h1>
          <RangeKeyboard />
        </div>
        <div className="range-actions">
          <button type="button" className="range-btn range-btn--primary" onClick={() => setView('test')}>
            음역 테스트 시작
          </button>
        </div>
      </section>
    )
  }

  return <MyRange range={range} history={history} onRetest={() => setView('test')} onEdit={() => setView('edit')} />
}

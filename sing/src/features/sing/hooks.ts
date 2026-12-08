import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { HudState, SingSession } from './session'

/** 화면 주사율마다 callback을 부른다. React 상태를 바꾸지 않는 그리기·DOM 갱신에 쓴다. */
export function useFrame(callback: () => void): void {
  const latest = useRef(callback)
  useEffect(() => {
    latest.current = callback
  })
  useEffect(() => {
    let id = requestAnimationFrame(function tick() {
      latest.current()
      id = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(id)
  }, [])
}

/** 노트 단위로 바뀌는 화면 상태(점수, 콤보, 반복 회차 등) */
export function useHud(session: SingSession): HudState {
  return useSyncExternalStore(session.subscribe, session.getSnapshot)
}

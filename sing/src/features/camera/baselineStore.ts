/**
 * 기준 자세 저장소. 지금은 localStorage이고, 사용자별 저장소가 정해지면 이 파일만 바꾼다.
 * 부스는 사용자가 바뀌므로 오래된 기준은 쓰지 않는다.
 */
import { BASELINE_MAX_AGE_MS } from './config'
import type { PostureBaseline } from './posture'

const KEY = 'sw2.camera.postureBaseline'

function isBaseline(value: unknown): value is PostureBaseline {
  if (typeof value !== 'object' || value === null) return false
  const b = value as Record<string, unknown>
  return typeof b.neck === 'number' && typeof b.tilt === 'number' && b.calibrated === true
}

/** 저장된 기준 자세. 없거나 깨졌거나 너무 오래됐으면 null. */
export function loadBaseline(now: number = Date.now()): PostureBaseline | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isBaseline(parsed)) return null
    const savedAt = parsed.savedAt ? Date.parse(parsed.savedAt) : NaN
    if (!Number.isFinite(savedAt) || now - savedAt > BASELINE_MAX_AGE_MS) return null
    return parsed
  } catch {
    return null
  }
}

export function saveBaseline(baseline: PostureBaseline, now: number = Date.now()): PostureBaseline {
  const saved = { ...baseline, savedAt: new Date(now).toISOString() }
  try {
    localStorage.setItem(KEY, JSON.stringify(saved))
  } catch {
    // 저장에 실패해도 이번 화면에서는 그대로 쓴다.
  }
  return saved
}

export function clearBaseline(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 지울 것이 없으면 그만이다.
  }
}

/**
 * 노래 화면에 겹쳐 보이는 네 층. 가사지처럼 하나씩 켜고 끈다(2×2×2×2 = 16가지).
 *   가사: 끄면 글자 대신 음절 자리만 보여 외워 부르기
 *   음정: 음정 바와 내 목소리
 *   표현: 가사지 표현 층(세기 형광펜, 숨, 점점 세게·여리게, 발음, 강조, 호흡 %, 코치 메모)
 *   발성: 확실히 적어 둔 가성과 두성 구역
 */
export type LayerId = 'lyrics' | 'pitch' | 'expression' | 'register'

export interface LayerInfo {
  id: LayerId
  label: string
  /** 단축키와 리모컨 번호(1~4) */
  key: string
  summary: string
}

export const LAYERS: readonly LayerInfo[] = [
  { id: 'lyrics', label: '가사', key: '1', summary: '끄면 음절 자리만 남아 외워서 부르기' },
  { id: 'pitch', label: '음정', key: '2', summary: '음정 바와 내 목소리 선' },
  { id: 'expression', label: '표현', key: '3', summary: '세기·숨·발음·강조·코치 메모' },
  { id: 'register', label: '발성', key: '4', summary: '가성·두성 구역(확실한 곳만)' },
]

export type Layers = Record<LayerId, boolean>

export const DEFAULT_LAYERS: Layers = { lyrics: true, pitch: false, expression: false, register: false }

const STORAGE_KEY = 'kiosk.layers'

/** "가사+음정" 같은 이름. 다 끄면 "빈 화면" */
export function layersLabel(layers: Layers): string {
  const on = LAYERS.filter((layer) => layers[layer.id]).map((layer) => layer.label)
  return on.length === 0 ? '반주만' : on.join(' + ')
}

export function savedLayers(): Layers {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Layers> | null
    return value ? { ...DEFAULT_LAYERS, ...value } : DEFAULT_LAYERS
  } catch {
    return DEFAULT_LAYERS
  }
}

export function saveLayers(layers: Layers): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layers))
  } catch {
    // 저장 못 해도 이번 판에는 쓴다
  }
}

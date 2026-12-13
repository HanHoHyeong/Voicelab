import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearBaseline, loadBaseline, saveBaseline } from './baselineStore'
import { cameraFailureOf } from './cameraState'
import { coachingFor, coachingHeadline } from './coaching'
import { BASELINE_MAX_AGE_MS, POSE_ASSETS } from './config'
import {
  assessLevels,
  buildBaseline,
  computeMetrics,
  createPostureTracker,
  ISSUE_ORDER,
  measureDeviations,
} from './posture'
import { issueMeters, METER_THRESHOLD, readoutFor, topIssue } from './readout'
import { pickRecorderMimeType, recordingFileName } from './recorder'
import { synthesizePose } from './syntheticPose'

describe('cameraFailureOf', () => {
  it('getUserMedia 오류 이름을 안내할 이유로 바꾼다', () => {
    expect(cameraFailureOf({ name: 'NotAllowedError' })).toBe('denied')
    expect(cameraFailureOf({ name: 'NotFoundError' })).toBe('noCamera')
    expect(cameraFailureOf({ name: 'NotReadableError' })).toBe('busy')
    expect(cameraFailureOf({ name: 'NotSupportedError' })).toBe('unsupported')
    expect(cameraFailureOf(new Error('알 수 없음'))).toBe('cameraError')
    expect(cameraFailureOf(undefined)).toBe('cameraError')
  })
})

describe('녹화 도우미', () => {
  it('지원하는 첫 형식을 고르고, 없으면 브라우저 기본값에 맡긴다', () => {
    expect(pickRecorderMimeType(() => true)).toBe('video/webm;codecs=vp9')
    expect(pickRecorderMimeType((type) => type === 'video/mp4')).toBe('video/mp4')
    expect(pickRecorderMimeType(() => false)).toBeUndefined()
  })

  it('형식에 맞는 확장자로 파일 이름을 만든다', () => {
    const at = new Date(2026, 11, 3, 9, 5, 7)
    expect(recordingFileName('video/webm;codecs=vp9', at)).toBe('sw2-자세-20261203-090507.webm')
    expect(recordingFileName('video/mp4', at)).toBe('sw2-자세-20261203-090507.mp4')
    expect(recordingFileName('video/webm;codecs=vp9,opus', at, '노래')).toBe('sw2-노래-20261203-090507.webm')
  })

  it('소리를 함께 담을 때는 소리 코덱까지 적힌 형식을 먼저 고른다', () => {
    expect(pickRecorderMimeType(() => true, true)).toBe('video/webm;codecs=vp9,opus')
    expect(pickRecorderMimeType((type) => !type.includes('vp9'), true)).toBe('video/webm;codecs=vp8,opus')
    expect(pickRecorderMimeType((type) => type === 'video/webm', true)).toBe('video/webm')
    expect(pickRecorderMimeType(() => false, true)).toBeUndefined()
  })
})

describe('POSE_ASSETS', () => {
  it('wasm과 모델을 https 주소에서 받는다', () => {
    expect(POSE_ASSETS.wasmBaseUrl).toMatch(/^https:\/\/.+\/wasm$/)
    for (const url of Object.values(POSE_ASSETS.models)) expect(url).toMatch(/^https:\/\/.+\.task$/)
  })
})

describe('baselineStore', () => {
  function stubStorage() {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    })
    return data
  }

  const baseline = buildBaseline(
    Array.from({ length: 12 }, () => computeMetrics(synthesizePose())!),
    10,
  )!

  afterEach(() => vi.unstubAllGlobals())

  it('저장한 기준 자세를 다시 읽는다', () => {
    stubStorage()
    const now = Date.parse('2026-12-03T10:00:00Z')
    expect(loadBaseline(now)).toBeNull()
    const saved = saveBaseline(baseline, now)
    expect(saved.savedAt).toBe('2026-12-03T10:00:00.000Z')
    expect(loadBaseline(now + 60_000)).toEqual(saved)
    clearBaseline()
    expect(loadBaseline(now)).toBeNull()
  })

  it('오래된 기준이나 깨진 값은 쓰지 않는다', () => {
    const data = stubStorage()
    const now = Date.parse('2026-12-03T10:00:00Z')
    saveBaseline(baseline, now)
    expect(loadBaseline(now + BASELINE_MAX_AGE_MS + 1)).toBeNull()
    for (const key of data.keys()) data.set(key, '{"neck":"x"}')
    expect(loadBaseline(now)).toBeNull()
    for (const key of data.keys()) data.set(key, '깨진 값')
    expect(loadBaseline(now)).toBeNull()
  })

  it('저장소를 쓸 수 없어도 오류를 내지 않는다', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(loadBaseline()).toBeNull()
    expect(() => saveBaseline(baseline)).not.toThrow()
    expect(() => clearBaseline()).not.toThrow()
  })
})

describe('coachingFor', () => {
  const analyse = (params: Parameters<typeof synthesizePose>[0]) => {
    const deviations = measureDeviations(computeMetrics(synthesizePose(params))!, baselineOf())
    return { deviations, levels: assessLevels(deviations, true) }
  }
  const baselineOf = () => buildBaseline(Array.from({ length: 12 }, () => computeMetrics(synthesizePose())!), 10)!

  it('내려간 쪽 어깨를 알려 준다', () => {
    const left = analyse({ tiltDeg: 8 })
    expect(coachingFor('shoulderTilt', left.levels, left.deviations)).toContain('왼쪽')
    const right = analyse({ tiltDeg: -8 })
    expect(coachingFor('shoulderTilt', right.levels, right.deviations)).toContain('오른쪽')
  })

  it('어깨 말림은 어깨·가슴 펴기를, 구부정은 허리 세우기를 권한다', () => {
    const rounded = analyse({ shoulderRound: 0.04 })
    expect(coachingFor('shoulderRounded', rounded.levels, rounded.deviations)).toContain('가슴을 펴세요')
    const leaning = analyse({ leanDeg: 18 })
    expect(coachingFor('slouch', leaning.levels, leaning.deviations)).toContain('허리를 세우고')
  })

  it('거북목이 고개 숙임에서 왔으면 시선을 올리게 한다', () => {
    const nodding = analyse({ headPitchDeg: 30 })
    expect(coachingFor('headForward', nodding.levels, nodding.deviations)).toContain('시선')
  })
})

describe('판정 표시(readout)', () => {
  const baseline = buildBaseline(Array.from({ length: 12 }, () => computeMetrics(synthesizePose())!), 10)!

  /** 같은 자세를 3초 동안 넣은 뒤의 마지막 판정 */
  const settle = (params: Parameters<typeof synthesizePose>[0], calibrated = true) => {
    const tracker = createPostureTracker(calibrated ? baseline : null)
    let frame = tracker.update(synthesizePose(params), 0)
    for (let i = 1; i <= 36; i++) frame = tracker.update(synthesizePose(params), i / 12)
    return frame
  }
  const running = { enabled: true, hasSource: true, calibrating: false, phase: 'running' as const }

  it('꺼짐, 준비 중, 실패를 구분해 알려 준다', () => {
    const idle = { status: null, frame: undefined }
    expect(readoutFor({ ...running, ...idle, enabled: false }).tone).toBe('idle')
    expect(readoutFor({ ...running, ...idle, hasSource: false }).headline).toContain('파일')
    expect(readoutFor({ ...running, ...idle, phase: 'loadingModel' }).tone).toBe('busy')
    const denied = readoutFor({ ...running, ...idle, phase: 'denied' })
    expect(denied).toEqual({ tone: 'error', headline: '카메라 권한이 필요해요', detail: null })
  })

  it('사람이 없거나 옆을 보면 움직여 달라고 한다', () => {
    const none = readoutFor({ ...running, status: { detected: false, issues: [], score: 0 }, frame: undefined })
    expect(none.tone).toBe('prompt')
    expect(none.headline).toContain('화면 안으로')
    const turned = settle({ turnDeg: 50 })
    expect(turned.frontal).toBe(false)
    expect(readoutFor({ ...running, status: turned.status, frame: turned }).headline).toBe('정면을 봐 주세요')
  })

  it('바른 자세와 고칠 자세를 한 문장으로 알려 준다', () => {
    const good = settle({})
    expect(readoutFor({ ...running, status: good.status, frame: good }).tone).toBe('good')

    const raised = settle({ shoulderLift: 0.05 })
    expect(raised.status.issues).toContain('shoulderRaised')
    const readout = readoutFor({ ...running, status: raised.status, frame: raised })
    expect(readout.tone).toBe('issue')
    expect(readout.headline).toBe(coachingHeadline('shoulderRaised', raised.levels))
    expect(readout.detail).toBe(coachingFor('shoulderRaised', raised.levels, raised.deviations))
    expect(readoutFor({ ...running, calibrating: true, status: raised.status, frame: raised }).tone).toBe('prompt')
  })

  it('문제가 여럿이면 기준을 가장 많이 넘은 것을 고른다', () => {
    const frame = settle({ tiltDeg: 10 })
    const status = { detected: true, issues: ['shoulderRaised', 'shoulderTilt'] as const, score: 60 }
    expect(topIssue({ ...status, issues: [...status.issues] }, frame)).toBe('shoulderTilt')
    expect(topIssue({ detected: true, issues: [], score: 100 }, frame)).toBeNull()
  })

  it('원인 신호에 따라 짧은 지시가 달라진다', () => {
    expect(coachingHeadline('shoulderRounded', settle({ shoulderRound: 0.04 }).levels)).toBe('어깨와 가슴을 펴세요')
    expect(coachingHeadline('slouch', settle({ leanDeg: 18 }).levels)).toBe('허리를 세우세요')
    expect(coachingHeadline('headForward', settle({ headPitchDeg: 30 }).levels)).toBe('시선을 정면으로 올리세요')
    expect(coachingHeadline('headForward', null)).toBe('목을 길게 세우세요')
  })

  it('게이지는 기준선 위치와 상태를 알려 준다', () => {
    expect(METER_THRESHOLD).toBeCloseTo(2 / 3)

    const raised = settle({ shoulderLift: 0.05 })
    const meters = issueMeters(raised.status, raised, true)
    expect(meters.map((m) => m.issue)).toEqual([...ISSUE_ORDER])
    const shoulder = meters.find((m) => m.issue === 'shoulderRaised')!
    expect(shoulder.state).toBe('over')
    expect(shoulder.fill).toBeGreaterThan(METER_THRESHOLD)
    expect(shoulder.fill).toBeLessThanOrEqual(1)
    expect(meters.find((m) => m.issue === 'shoulderTilt')!.state).toBe('ok')

    const good = settle({})
    expect(issueMeters(good.status, good, true).every((m) => m.state === 'ok')).toBe(true)
    expect(issueMeters(good.status, good, false).every((m) => m.state === 'idle' && m.fill === 0)).toBe(true)
  })

  it('기준 자세가 없으면 어깨 말림, 구부정, 거북목은 볼 수 없다고 표시한다', () => {
    const frame = settle({}, false)
    const states = Object.fromEntries(issueMeters(frame.status, frame, true).map((m) => [m.issue, m.state]))
    expect(states).toEqual({
      shoulderRaised: 'ok',
      shoulderRounded: 'unavailable',
      slouch: 'unavailable',
      headForward: 'unavailable',
      shoulderTilt: 'ok',
    })
  })

  it('어깨를 말고 있으면 어깨와 가슴을 펴라고 알려 준다', () => {
    const rounded = settle({ shoulderRound: 0.04 })
    expect(rounded.status.issues).toEqual(['shoulderRounded'])
    const readout = readoutFor({ ...running, status: rounded.status, frame: rounded })
    expect(readout).toMatchObject({ tone: 'issue', headline: '어깨와 가슴을 펴세요' })
    const meter = issueMeters(rounded.status, rounded, true).find((m) => m.issue === 'shoulderRounded')!
    expect(meter.state).toBe('over')
  })

  it('엉덩이가 안 보이면 구부정은 볼 수 없다고 표시하고, 어깨 말림은 그대로 본다', () => {
    const frame = settle({ shoulderRound: 0.04, hipsVisible: false })
    const states = Object.fromEntries(issueMeters(frame.status, frame, true).map((m) => [m.issue, m.state]))
    expect(states.slouch).toBe('hidden')
    expect(states.shoulderRounded).toBe('over')
  })
})

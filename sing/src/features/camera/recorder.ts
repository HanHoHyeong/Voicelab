/**
 * 카메라 영상 녹화(MediaRecorder). 녹화본은 브라우저 메모리에만 두고, 사용자가 저장을 누르면 기기에 내려받는다.
 * 소리는 녹화를 시작할 때 options.audio로 받은 트랙을 영상과 함께 담는다
 * (노래 화면: 엔진이 섞어 준 반주 + 목소리, 자세 카메라 화면: 마이크).
 */
import { useCallback, useEffect, useRef, useState } from 'react'

const VIDEO_ONLY_CANDIDATES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
const WITH_AUDIO_CANDIDATES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']

/** 브라우저가 지원하는 첫 번째 녹화 형식. 없으면 undefined(브라우저 기본값에 맡긴다). */
export function pickRecorderMimeType(isSupported: (type: string) => boolean, withAudio = false): string | undefined {
  return (withAudio ? WITH_AUDIO_CANDIDATES : VIDEO_ONLY_CANDIDATES).find((type) => isSupported(type))
}

/** 녹화에 넣을 소리 */
export interface RecorderAudio {
  stream: MediaStream
  /** 녹화가 끝나면 불린다(녹화하려고 따로 연 마이크를 닫을 때 쓴다) */
  release?: () => void
}

export interface RecorderOptions {
  /** 녹화를 시작할 때 소리를 얻는 함수. 없거나 null을 돌려주면 영상만 담는다. */
  audio?: () => RecorderAudio | null | Promise<RecorderAudio | null>
  /** 파일 이름에 넣을 말. 기본값은 '자세'. */
  label?: string
}

/**
 * 녹화에 넣을 마이크를 연다. 권한이 없거나 마이크가 없으면 null(영상만 녹화한다).
 * 엔진 없이 녹화하는 화면(자세 카메라)에서 쓴다.
 */
export async function openRecordingMic(): Promise<RecorderAudio | null> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    return { stream, release: () => stream.getTracks().forEach((track) => track.stop()) }
  } catch {
    return null
  }
}

/** 녹화 형식에 맞는 파일 이름. 예: sw2-자세-20261203-153000.webm */
export function recordingFileName(mimeType: string, at: Date, label = '자세'): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp =
    `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}` +
    `-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  const extension = mimeType.includes('mp4') ? 'mp4' : 'webm'
  return `sw2-${label}-${stamp}.${extension}`
}

export interface Recording {
  url: string
  fileName: string
  sizeBytes: number
  durationSec: number
  /** 소리가 함께 담겼는지 */
  hasAudio: boolean
}

export interface Recorder {
  /** 이 브라우저에서 녹화할 수 있는지 */
  supported: boolean
  recording: boolean
  elapsedSec: number
  result: Recording | null
  error: string | null
  start(): void
  stop(): void
  /** 녹화본을 버린다 */
  discard(): void
}

export function useRecorder(stream: MediaStream | null, options: RecorderOptions = {}): Recorder {
  const supported = typeof MediaRecorder !== 'undefined'
  const recorderRef = useRef<MediaRecorder | null>(null)
  /** 소리를 얻는 동안 시작을 한 번 더 누르지 못하게 막는다 */
  const startingRef = useRef(false)
  const optionsRef = useRef(options)
  const streamRef = useRef(stream)
  useEffect(() => {
    optionsRef.current = options
    streamRef.current = stream
  })
  const [recording, setRecording] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [result, setResult] = useState<Recording | null>(null)
  const [error, setError] = useState<string | null>(null)

  const stop = useCallback(() => {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
  }, [])

  const discard = useCallback(() => {
    setResult((prev) => {
      if (prev) URL.revokeObjectURL(prev.url)
      return null
    })
  }, [])

  const start = useCallback(() => {
    if (!supported || !stream || recorderRef.current || startingRef.current) return
    startingRef.current = true
    setError(null)
    discard()
    void (async () => {
      let audio: RecorderAudio | null = null
      try {
        audio = (await optionsRef.current.audio?.()) ?? null
      } catch {
        audio = null
      }
      startingRef.current = false
      // 소리를 얻는 동안 카메라가 꺼졌으면 그만둔다
      if (streamRef.current !== stream) {
        audio?.release?.()
        return
      }
      try {
        const audioTracks = audio?.stream.getAudioTracks().filter((track) => track.readyState === 'live') ?? []
        const hasAudio = audioTracks.length > 0
        const mimeType = pickRecorderMimeType((type) => MediaRecorder.isTypeSupported(type), hasAudio)
        const combined = new MediaStream([...stream.getVideoTracks(), ...audioTracks])
        const recorder = new MediaRecorder(combined, mimeType ? { mimeType } : undefined)
        const chunks: Blob[] = []
        const startedAt = performance.now()
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data)
        }
        recorder.onerror = () => setError('녹화하다가 오류가 났어요. 다시 시작해 주세요.')
        recorder.onstop = () => {
          recorderRef.current = null
          audio?.release?.()
          setRecording(false)
          const type = recorder.mimeType || mimeType || 'video/webm'
          const blob = new Blob(chunks, { type })
          if (blob.size === 0) {
            setError('녹화된 내용이 없어요.')
            return
          }
          setResult({
            url: URL.createObjectURL(blob),
            fileName: recordingFileName(type, new Date(), optionsRef.current.label),
            sizeBytes: blob.size,
            durationSec: (performance.now() - startedAt) / 1000,
            hasAudio,
          })
        }
        recorder.start(1000)
        recorderRef.current = recorder
        setElapsedSec(0)
        setRecording(true)
      } catch {
        audio?.release?.()
        setError('이 브라우저에서는 녹화를 시작할 수 없어요.')
      }
    })()
  }, [supported, stream, discard])

  // 녹화 시간 표시
  useEffect(() => {
    if (!recording) return
    const startedAt = performance.now()
    const timer = window.setInterval(() => setElapsedSec((performance.now() - startedAt) / 1000), 250)
    return () => window.clearInterval(timer)
  }, [recording])

  // 카메라가 꺼지면 녹화도 끝낸다.
  useEffect(() => stop, [stream, stop])

  // 화면을 떠날 때 녹화본 주소를 푼다.
  const resultRef = useRef(result)
  useEffect(() => {
    resultRef.current = result
  }, [result])
  useEffect(
    () => () => {
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url)
    },
    [],
  )

  return { supported, recording, elapsedSec, result, error, start, stop, discard }
}

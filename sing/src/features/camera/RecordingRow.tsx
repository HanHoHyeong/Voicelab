import { useRef, useState } from 'react'
import './camera.css'
import type { Recording } from './recorder'

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void }

function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * 녹화본 한 줄(10차 시안): 작은 화면(누르면 크게 재생), 오른쪽에 저장·지우기, 그 아래 길이와 크기.
 * 결과 화면과 자세 카메라 화면이 같이 쓴다.
 */
export function RecordingRow({ recording, onDiscard }: { recording: Recording; onDiscard: () => void }) {
  const videoRef = useRef<FullscreenVideo>(null)
  const [playing, setPlaying] = useState(false)

  const watch = () => {
    const video = videoRef.current
    if (!video) return
    video.play().catch(() => undefined)
    try {
      if (video.requestFullscreen) video.requestFullscreen().catch(() => undefined)
      else video.webkitEnterFullscreen?.()
    } catch {
      // 크게 볼 수 없으면 작은 화면에서 그대로 재생한다
    }
  }

  return (
    <div className="camera-recording" role="group" aria-label="녹화본">
      <div className="camera-recording__thumb">
        <video
          ref={videoRef}
          src={recording.url}
          playsInline
          preload="metadata"
          controls={playing}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        {!playing && (
          <button type="button" className="camera-recording__play" onClick={watch} aria-label="녹화본 재생">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 3l14 9-14 9V3z" />
            </svg>
          </button>
        )}
      </div>
      <div>
        <div className="camera-recording__acts">
          <a className="camera-btn" href={recording.url} download={recording.fileName}>
            기기에 저장
          </a>
          <button type="button" className="camera-btn" onClick={onDiscard}>
            녹화본 지우기
          </button>
        </div>
        <p className="camera-recording__meta">
          길이 {formatClock(recording.durationSec)}, {(recording.sizeBytes / 1_000_000).toFixed(1)}MB,{' '}
          {recording.hasAudio ? '소리 포함' : '소리 없음'}
        </p>
      </div>
    </div>
  )
}

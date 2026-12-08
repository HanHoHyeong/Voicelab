import { useState } from 'react'
import type { PostureStatus } from '../../core/types'
import { loadBaseline } from './baselineStore'
import { PostureView } from './PostureView'

export interface PostureCameraProps {
  /** false면 카메라를 끄고 아무것도 그리지 않는다 */
  enabled: boolean
  /** 자세 판정이 바뀔 때마다 호출된다 */
  onPosture?: (status: PostureStatus) => void
  /** 카메라 영상 스트림이 준비되거나 꺼질 때 호출된다(녹화용) */
  onStream?: (stream: MediaStream | null) => void
  className?: string
}

/**
 * 노래 화면 구석에 올리는 자세 카메라.
 * 켜져 있는 동안 거울 모드 미리보기와 어깨선, 문제 표시를 그리고 부모 크기에 맞춰 채운다.
 * 꺼지면 카메라 스트림을 멈추고(트랙 stop) 아무것도 그리지 않는다.
 * 영상은 브라우저 안에서만 분석하고 기기 밖으로 보내지 않는다.
 *
 * 기준 자세는 자세 카메라 화면(#/camera)에서 잡아 둔 것을 쓴다. 없으면 평균 체형 기본값과 비교하므로
 * 어깨 들림(크게 든 경우)과 어깨 기울어짐만 판정한다.
 */
export function PostureCamera({ enabled, onPosture, onStream, className }: PostureCameraProps) {
  if (!enabled) return null
  return <ActivePostureCamera onPosture={onPosture} onStream={onStream} className={className} />
}

function ActivePostureCamera({ onPosture, onStream, className }: Omit<PostureCameraProps, 'enabled'>) {
  // 켤 때마다 저장된 기준 자세를 다시 읽는다.
  const [baseline] = useState(() => loadBaseline())
  return <PostureView baseline={baseline} onPosture={onPosture} onStream={onStream} className={className} />
}

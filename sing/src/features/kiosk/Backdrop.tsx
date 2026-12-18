import { useEffect, useRef } from 'react'
import backgrounds from 'virtual:local-backgrounds'
import { SCENES, runScene, sceneFor, type SceneId } from './scenes'

/**
 * 노래방 배경. src/data/local/_backgrounds/에 영상이나 사진이 있으면 그것을, 없으면 움직이는 장면을 깐다.
 * 같은 곡은 늘 같은 배경이 나온다. 위에 얹는 글자가 읽히도록 아래쪽을 어둡게 덮는다.
 */
export function Backdrop({ songId, dim = 0.35, scene, shift = 0 }: { songId: string | null; dim?: number; scene?: SceneId; shift?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // shift: 곡 구간이 바뀔 때마다 다음 영상·장면으로 넘긴다
  const media = backgrounds.length > 0 ? backgrounds[(hash(songId ?? 'home') + shift) % backgrounds.length] : null
  const base = SCENES.findIndex((item) => item.id === (scene ?? sceneFor(songId)))
  const sceneId = SCENES[(base + shift) % SCENES.length].id

  useEffect(() => {
    if (media || !canvasRef.current) return
    return runScene(canvasRef.current, sceneId, hash(songId ?? 'home'))
  }, [media, sceneId, songId])

  return (
    <div className="kq-bd" aria-hidden="true" style={{ ['--kq-dim' as string]: String(dim) }}>
      {media?.kind === 'video' ? (
        <video key={media.url} className="kq-bd__media kq-bd__media--in" src={media.url} autoPlay muted loop playsInline />
      ) : media ? (
        <img key={media.url} className="kq-bd__media kq-bd__media--still kq-bd__media--in" src={media.url} alt="" />
      ) : (
        <canvas key={sceneId} ref={canvasRef} className="kq-bd__media kq-bd__media--in" />
      )}
      <div className="kq-bd__shade" />
    </div>
  )
}

function hash(text: string): number {
  let value = 0
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) >>> 0
  return value
}

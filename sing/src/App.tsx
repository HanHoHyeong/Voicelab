import { useEffect, useState, type ComponentType } from 'react'
import AudioLabPage from './audio/AudioLabPage'
import CounterPage from './features/kiosk/CounterPage'
import KioskPage from './features/kiosk/KioskPage'
import RemotePage from './features/kiosk/RemotePage'
import CameraPage from './features/camera'
import RangePage from './features/range'
import SingPage from './features/sing'
import SongsPage from './features/songs'

interface Route {
  path: string
  label: string
  Page: ComponentType
}

/** 메뉴 없이 화면 전체를 쓰는 주소: 노래방 키오스크(TV)와 휴대폰 리모컨 */
const FULLSCREEN_ROUTES: Record<string, ComponentType> = {
  '/kiosk': KioskPage,
  '/remote': RemotePage,
  '/counter': CounterPage,
}

const ROUTES: Route[] = [
  { path: '/kiosk', label: '노래방', Page: KioskPage },
  { path: '/songs', label: '곡 선택', Page: SongsPage },
  { path: '/sing', label: '노래하기', Page: SingPage },
  { path: '/range', label: '음역대', Page: RangePage },
  { path: '/camera', label: '자세 카메라', Page: CameraPage },
  { path: '/lab', label: '오디오 실험실', Page: AudioLabPage },
]

function currentPath(): string {
  return window.location.hash.replace(/^#/, '').split('?')[0] || '/songs'
}

export default function App() {
  const [path, setPath] = useState(currentPath)

  useEffect(() => {
    const onHashChange = () => setPath(currentPath())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const Fullscreen = FULLSCREEN_ROUTES[path]
  if (Fullscreen) return <Fullscreen />

  const route = ROUTES.find((r) => r.path === path) ?? ROUTES[1]

  return (
    <div className="app">
      <nav className="app-nav" aria-label="주 메뉴">
        <span className="app-nav__brand">SW2</span>
        {ROUTES.map((r) => (
          <a key={r.path} href={`#${r.path}`} aria-current={r.path === route.path ? 'page' : undefined}>
            {r.label}
          </a>
        ))}
      </nav>
      <main className="app-main">
        <route.Page />
      </main>
    </div>
  )
}

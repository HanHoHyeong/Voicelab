import { useEffect, useState, type ComponentType } from 'react'
import AudioLabPage from './audio/AudioLabPage'
import CameraPage from './features/camera'
import RangePage from './features/range'
import SingPage from './features/sing'
import SongsPage from './features/songs'

interface Route {
  path: string
  label: string
  Page: ComponentType
}

const ROUTES: Route[] = [
  { path: '/songs', label: '곡 선택', Page: SongsPage },
  { path: '/sing', label: '노래하기', Page: SingPage },
  { path: '/range', label: '음역대', Page: RangePage },
  { path: '/camera', label: '자세 카메라', Page: CameraPage },
  { path: '/lab', label: '오디오 실험실', Page: AudioLabPage },
]

function currentPath(): string {
  return window.location.hash.replace(/^#/, '').split('?')[0] || ROUTES[0].path
}

export default function App() {
  const [path, setPath] = useState(currentPath)

  useEffect(() => {
    const onHashChange = () => setPath(currentPath())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const route = ROUTES.find((r) => r.path === path) ?? ROUTES[0]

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

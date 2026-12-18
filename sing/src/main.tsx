import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './device'
import './styles/tokens.css'
import './styles/app.css'
import App from './App.tsx'

// 노래방처럼 어두운 화면이 기본이다(토큰의 [data-theme='dark'])
document.documentElement.dataset.theme = 'dark'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

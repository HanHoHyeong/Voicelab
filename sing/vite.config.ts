import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const LOCAL_SONGS_MODULE = 'virtual:local-songs'
const LOCAL_SONGS_DIR = fileURLToPath(new URL('./src/data/local/', import.meta.url))

/**
 * 로컬 곡 목록 모듈(virtual:local-songs). src/data/local/<곡 id>/song.json을 읽는다.
 * 실제 곡의 가사와 음원은 저장소에 넣지 않으므로 그 폴더는 git이 무시하고(scripts/import-lyric-sheet.mjs가 만든다),
 * 개발 서버와 테스트에서만 채운다. 빌드에는 빈 목록이 들어가 배포물에 곡이 실리지 않는다.
 * song.json 안의 파일 이름(반주, 커버)은 개발 서버 주소로 바꿔 준다. 곡을 새로 만들었으면 개발 서버를 다시 켠다.
 */
function localSongs(): Plugin {
  let isBuild = false
  return {
    name: 'local-songs',
    configResolved(config) {
      isBuild = config.command === 'build'
    },
    resolveId(id) {
      if ([LOCAL_SONGS_MODULE, LOCAL_BACKGROUNDS_MODULE, LOCAL_CHART_MODULE, LOCAL_COVERS_MODULE].includes(id)) return `\0${id}`
      return undefined
    },
    load(id) {
      if (id === `\0${LOCAL_COVERS_MODULE}`) return `export default ${JSON.stringify(isBuild ? {} : readLocalCovers())}`
      if (id === `\0${LOCAL_CHART_MODULE}`) return `export default ${JSON.stringify(isBuild ? null : readLocalChart())}`
      if (id === `\0${LOCAL_BACKGROUNDS_MODULE}`) return `export default ${JSON.stringify(isBuild ? [] : readLocalBackgrounds())}`
      if (id !== `\0${LOCAL_SONGS_MODULE}`) return undefined
      return `export default ${JSON.stringify(isBuild ? [] : readLocalSongs())}`
    },
  }
}

const LOCAL_BACKGROUNDS_MODULE = 'virtual:local-backgrounds'
const LOCAL_CHART_MODULE = 'virtual:local-chart'
const LOCAL_COVERS_MODULE = 'virtual:local-covers'
const COVER_FILE = /^(\d+)\.(jpe?g|png|webp)$/i

/** 차트 곡 앨범 커버(src/data/local/_covers/<곡 번호>.jpg). 없으면 앱이 커버를 그려 쓴다. */
function readLocalCovers(): Record<string, string> {
  const dir = join(LOCAL_SONGS_DIR, '_covers')
  if (!existsSync(dir)) return {}
  const covers: Record<string, string> = {}
  for (const name of readdirSync(dir)) {
    const match = COVER_FILE.exec(name)
    if (match) covers[String(Number(match[1]))] = `/src/data/local/_covers/${encodeURIComponent(name)}`
  }
  return covers
}

/** 노래방 인기차트 목록(src/data/local/_chart.json: 순위, 곡 번호, 제목, 가수). 키오스크 선곡 화면에 보여 준다. */
function readLocalChart(): unknown {
  const file = join(LOCAL_SONGS_DIR, '_chart.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
}
const BACKGROUND_FILE = /\.(mp4|webm|jpe?g|png|webp)$/i

/** 노래방 배경 영상·사진(src/data/local/_backgrounds/). 저작권 있는 영상일 수 있어 곡처럼 git에 넣지 않는다. */
function readLocalBackgrounds(): { url: string; kind: 'video' | 'image' }[] {
  const dir = join(LOCAL_SONGS_DIR, '_backgrounds')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => BACKGROUND_FILE.test(name))
    .sort()
    .map((name) => ({
      url: `/src/data/local/_backgrounds/${encodeURIComponent(name)}`,
      kind: /\.(mp4|webm)$/i.test(name) ? 'video' : 'image',
    }))
}

function readLocalSongs(): unknown[] {
  if (!existsSync(LOCAL_SONGS_DIR)) return []
  return readdirSync(LOCAL_SONGS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(LOCAL_SONGS_DIR, entry.name, 'song.json')))
    .map((entry) => {
      const song = JSON.parse(readFileSync(join(LOCAL_SONGS_DIR, entry.name, 'song.json'), 'utf8'))
      const url = (file: unknown) =>
        typeof file === 'string' && file !== ''
          ? `/src/data/local/${encodeURIComponent(entry.name)}/${encodeURIComponent(file)}`
          : undefined
      // 가사지 표현 층(scripts/import-lyric-sheet.mjs가 쓴 sheet.json)이 있으면 곡에 붙인다
      const sheetFile = join(LOCAL_SONGS_DIR, entry.name, 'sheet.json')
      const sheet = existsSync(sheetFile) ? JSON.parse(readFileSync(sheetFile, 'utf8')) : undefined
      return {
        ...song,
        ...(sheet ? { sheet } : {}),
        audio: { backingUrl: url(song.audio?.backingUrl), guideUrl: url(song.audio?.guideUrl) },
        coverUrl: url(song.coverUrl),
      }
    })
}

export default defineConfig({
  plugins: [react(), localSongs()],
  // 보이스랩의 dist/ 아래 /sing/ 경로로 서비스된다. GitHub Pages처럼 하위 경로에 올라가도 깨지지 않게 상대 경로를 쓴다.
  base: './',
  // 노래방 키오스크 API(저장소 루트의 node server.mjs, 기본 4173)
  server: {
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.KIOSK_API_PORT ?? 4173}`, changeOrigin: false } },
  },
  build: {
    outDir: '../dist/sing',
    emptyOutDir: true,
    // 오디오 워크릿은 data: 주소가 아닌 실제 파일로 내보낸다(addModule이 파일 주소를 받게).
    assetsInlineLimit: 0,
    rolldownOptions: {
      output: {
        // 패키지 경로에서 따온 이름이 점(.)으로 시작하면 정적 호스팅에서 빠질 수 있어 이름을 고정한다.
        chunkFileNames: 'assets/chunk-[hash].js',
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})

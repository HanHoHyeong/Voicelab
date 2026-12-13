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
      return id === LOCAL_SONGS_MODULE ? `\0${LOCAL_SONGS_MODULE}` : undefined
    },
    load(id) {
      if (id !== `\0${LOCAL_SONGS_MODULE}`) return undefined
      return `export default ${JSON.stringify(isBuild ? [] : readLocalSongs())}`
    },
  }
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
      return {
        ...song,
        audio: { backingUrl: url(song.audio?.backingUrl), guideUrl: url(song.audio?.guideUrl) },
        coverUrl: url(song.coverUrl),
      }
    })
}

export default defineConfig({
  plugins: [react(), localSongs()],
  // 보이스랩의 dist/ 아래 /sing/ 경로로 서비스된다. GitHub Pages처럼 하위 경로에 올라가도 깨지지 않게 상대 경로를 쓴다.
  base: './',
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

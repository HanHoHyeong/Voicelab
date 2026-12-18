/**
 * vite.config.ts의 local-songs 플러그인이 만드는 로컬 곡 목록(src/data/local, git이 무시하는 폴더).
 * 개발 서버와 테스트에서만 채워지고, 빌드에서는 빈 배열이다.
 */
declare module 'virtual:local-songs' {
  const songs: import('../core/types').Song[]
  export default songs
}

declare module 'virtual:local-backgrounds' {
  /** 노래방 배경 영상·사진(src/data/local/_backgrounds/). 빌드에는 빈 목록. */
  const backgrounds: { url: string; kind: 'video' | 'image' }[]
  export default backgrounds
}

declare module 'virtual:local-chart' {
  /** 노래방 인기차트(src/data/local/_chart.json). 없거나 빌드면 null. */
  const chart: { source: string; fetchedAt: string; entries: { rank: number; number: number; title: string; artist: string }[] } | null
  export default chart
}

declare module 'virtual:local-covers' {
  /** 곡 번호 → 앨범 커버 주소(src/data/local/_covers/). 빌드면 빈 객체. */
  const covers: Record<string, string>
  export default covers
}

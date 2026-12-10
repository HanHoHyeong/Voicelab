/**
 * vite.config.ts의 local-songs 플러그인이 만드는 로컬 곡 목록(src/data/local, git이 무시하는 폴더).
 * 개발 서버와 테스트에서만 채워지고, 빌드에서는 빈 배열이다.
 */
declare module 'virtual:local-songs' {
  const songs: import('../core/types').Song[]
  export default songs
}

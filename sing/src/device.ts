/**
 * 부스에서 열렸는지. 부스 기기는 주소에 ?booth를 붙여 연다(예: /?booth#/songs).
 * 화면 크기로 정하지 않는다: 1920×1080 컴퓨터 모니터에서도 부스 화면이 뜨게 된다.
 * 부스에서는 <html data-device="booth" data-theme="dark">로 고정한다(docs/design/DESIGN.md 4절 "토큰 파일의 짜임").
 */
export const IS_BOOTH = new URLSearchParams(window.location.search).has('booth')

if (IS_BOOTH) {
  document.documentElement.dataset.device = 'booth'
  document.documentElement.dataset.theme = 'dark'
}

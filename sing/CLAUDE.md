# SW2

노래 코칭·노래방 웹앱(React + TypeScript + Vite). 구조, 데이터 규칙, 작업 분담은 [docs/PLAN.md](docs/PLAN.md)를 먼저 읽는다.

## 명령

- `npm run dev` 개발 서버, `npm run typecheck`, `npm test`(vitest), `npm run lint`(oxlint)
- 변경 후에는 typecheck, test, lint를 모두 통과시킨다.

## 규칙

- 화면 코드는 `src/core/contracts.ts`의 인터페이스에만 의존하고, 엔진은 `createEngine()`으로 얻는다.
- 시간은 곡 시간(초), 음높이는 MIDI 번호. 키 변경은 `transport.transpose`로만 표현한다.
- 색·간격은 `src/styles/tokens.css`의 토큰을 쓴다.
- `tsconfig`가 `erasableSyntaxOnly`와 `verbatimModuleSyntax`를 켠다: `enum`과 생성자 매개변수 속성을 쓰지 않고, 타입은 `import type`으로 가져온다.
- 화면 문구와 주석은 한국어로 쓴다.
- 실제 곡의 가사나 음원을 저장소에 넣지 않는다. 개발은 `src/data/`의 자체 제작 더미 곡으로 한다(목록은 `src/data/songs.ts`).

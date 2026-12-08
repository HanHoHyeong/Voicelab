# 전규민 파트 구현 계획

1차 회의(2026-12-03) 기준이며 팀 확정 전이다. 웹앱(React + TypeScript + Vite)으로 만든다.
부스의 가로 대형 화면을 기준으로 하되 좁은 화면에서도 깨지지 않게 한다.

## 범위

| 순위 | 기능 | 폴더 |
|---|---|---|
| 1 | 노래 화면 전체(시작~결과), 한 소절 구간 반복 | `src/features/sing/` |
| 1 | 음역 테스트, 키 추천 | `src/features/range/` |
| 1 | 곡 목록, 곡 선택 | `src/features/songs/`, `src/data/songs.ts` |
| 1 | 오디오 엔진(재생, 마이크 피치 검출, 반복, 속도, 키 변경) | `src/audio/` |
| 2 | 카메라 자세 체크, 녹화 | `src/features/camera/` |

채점 알고리즘(김대환), 코칭 영상(김석훈), 로그인·성장기록·커뮤니티(한호형)는 범위 밖이다.
노래 화면의 판정(Perfect/Good 등)은 화면 표시용 간이 판정이며, 김대환의 채점 결과가 오면 교체한다.

## 구조

```
src/
  core/        공통 타입·계약·유틸·목 엔진 (기반. 기능 작업에서 고치지 않는다)
    types.ts       Song, Note, Phrase, Section, VocalRange, KeyRecommendation, PostureStatus
    contracts.ts   Transport, PitchSource, PitchFrame, LoopRange, Engine
    music.ts       hz/MIDI 변환, cent 오차, noteAt, songPitchRange
    engine.ts      createEngine(song): 화면이 엔진을 얻는 유일한 입구
    storage.ts     사용자 음역대 저장(localStorage, DB 대용)
    mock/          소리 없는 Transport, 멜로디를 따라 부르는 가짜 목소리
  data/            곡 목록(songs.ts)과 더미 곡 3개(자체 제작 멜로디·가사), 박자 단위 설계도를 Song으로 바꾸는 songBuilder.ts
  styles/tokens.css 색·간격 토큰(발성 색, 판정 색 포함)
  audio/           실제 Web Audio 엔진 + 오디오 실험실 화면
  features/sing|range|camera|songs/
```

원칙: 화면 코드는 `core/contracts.ts`의 인터페이스에만 의존한다. 오디오 구현이 바뀌어도 화면은 그대로다.

## 데이터 규칙

- 시간은 전부 곡 시간(초), 음높이는 MIDI 번호(소수 허용).
- 곡 데이터는 원키 기준이고, 키 변경은 `transport.transpose`(반음)로만 표현한다. 화면의 기준음은 `note.midi + transport.transpose`.
- 발성 구분(흉성/믹스/두성/가성)은 기준 노트의 `register` 표기를 그대로 색칠한다. 사용자 목소리에서 자동 판별하지 않는다.
- 소절(`Phrase`)이 구간 반복의 기본 단위다.
- 김대환의 실제 데이터(멜로디 MIDI, 가사 타임스탬프, 구간 마커, MR)는 `Song` 형태로 변환해 `data/`에 넣고 `data/songs.ts`의 `SONGS`에 더한다.

## 기능 간 공개 API (시그니처 고정)

| 제공 | 위치 | 사용처 |
|---|---|---|
| `createEngine(song, options?)` | `src/core/engine.ts` | 모든 화면 |
| `recommendKey(song, range): KeyRecommendation` | `src/features/range/recommend.ts` | 노래 화면 시작 단계 |
| `SONGS`, `selectedSong()`, `selectSong(id)` | `src/data/songs.ts` | 곡 선택 화면(고르기), 노래 화면·키 추천(고른 곡 조회) |
| `loadVocalRange()` / `saveVocalRange()` | `src/core/storage.ts` | 음역 테스트(저장), 노래 화면(조회) |
| `<PostureCamera enabled onPosture onStream />` | `src/features/camera/PostureCamera.tsx` | 노래 화면 |
| `useRecorder(stream, { audio, label })` | `src/features/camera/recorder.ts` | 노래 화면(영상 + 반주·목소리 녹화), 자세 카메라 화면 |
| `engine.recordingAudio()` | `src/core/contracts.ts` | 녹화에 넣을 소리 트랙(반주 + 마이크) |

기반에는 위 항목의 자리표시 구현이 들어 있다. 각 작업은 자기 폴더의 구현만 바꾸고 시그니처는 유지한다.

## 병렬 작업 분담

네 작업은 `feat/sing-foundation`에서 각자 워크트리·브랜치로 갈라져 동시에 진행한다. 서로 다른 폴더만 고친다.

| 작업 | 소유 파일 | 개발 서버 |
|---|---|---|
| 오디오 엔진 | `src/audio/**`, `src/core/engine.ts` | `web-audio` (5181) |
| 노래 화면 | `src/features/sing/**` | `web-sing` (5182) |
| 음역대 | `src/features/range/**` | `web-range` (5183) |
| 카메라 | `src/features/camera/**` | `web-camera` (5184) |

공통 규칙:
- 소유 파일 밖(`src/core/**`, `src/App.tsx`, `src/styles/**`, `package.json`, 다른 기능 폴더)은 고치지 않는다. 계약에 빠진 것이 있으면 고치지 말고 보고서에 적는다.
- 의존성은 이미 설치돼 있다(pitchy, @mediapipe/tasks-vision, @soundtouchjs/audio-worklet). 새 패키지가 꼭 필요하면 추가하고 보고서에 적는다.
- 순수 로직은 vitest 단위 테스트를 붙인다. 끝내기 전 `npm run typecheck`, `npm test`, `npm run lint`가 통과해야 한다.
- 마이크·카메라가 없는 환경에서도 검증할 수 있어야 한다(목 엔진, 합성 입력).
- 자기 브랜치에 커밋만 하고 push하지 않는다.

## 통합 순서

1. 오디오 엔진 브랜치를 먼저 합친다(`createEngine`이 실제 엔진을 돌려주게 됨).
2. 음역대, 카메라 브랜치를 합친다(자리표시가 실제 구현으로 바뀜).
3. 노래 화면 브랜치를 합치고, 실제 엔진·키 추천·카메라가 화면에서 함께 도는지 확인한다.
4. 실제 마이크와 이어폰으로 지연 보정과 판정을 사람이 직접 확인한다.

## 팀에 확인할 것

- 플랫폼을 웹으로 확정할지(한호형).
- 멜로디 데이터에 발성 구분·기법 표기를 누가 넣을지(김대환, 김석훈).
- 채점 결과 JSON 포맷과 회차별 점수 연동(김대환).
- 음역대를 저장할 실제 DB(한호형). 지금은 `core/storage.ts`의 localStorage.
- 카메라 영상의 저장 위치와 커뮤니티 녹화 범위.

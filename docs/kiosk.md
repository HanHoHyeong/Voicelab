# 노래방 키오스크

보이스랩 안의 노래방 모드. TV(키오스크) 화면과 휴대폰 리모컨, 그리고 둘을 잇는 서버로 되어 있다.

## 켜기 (개발·시연)

```bash
# 1) 서버: 방·예약·점수·꿀팁 API (저장소 루트, 4173)
node server.mjs            # DB는 ./kiosk.sqlite (KIOSK_DB_PATH로 바꿀 수 있음, git 무시)

# 2) 화면 (sing/, 5173) — /api는 1)로 넘어간다
cd sing && npm run dev -- --host
```

- 키오스크: `http://localhost:5173/#/kiosk` (마이크 없이 보려면 `#/kiosk?demo`)
- 리모컨: 키오스크 오른쪽 위 QR을 폰으로 찍는다. 폰이 같은 와이파이에 있어야 하고, 키오스크를 `localhost` 대신 PC의 사내 IP로 열어야 QR 주소가 폰에서 열린다.
- 앱 전체가 검정 테마로 바뀌었다(`main.tsx`에서 `data-theme='dark'`).

곡은 지금처럼 `sing/src/data/local/<id>/`에 있는 것만 나온다(빌드에는 실리지 않음).

## 페이지

왼쪽 메뉴로 옮겨 다닌다. 위 띠에는 방 번호, 곡 번호 입력창(숫자 키 다섯 개), 예약 곡 수, 남은 곡·시간, 로그인이 있고 아래 띠에는 예약 목록이 흐른다.

| 메뉴 | 내용 |
|---|---|
| 홈 | 오늘의 연습곡(바로 부르기), 메뉴 타일, 인기차트 TOP 10, 이 매장 인기곡, 꿀팁 인기글 |
| 인기차트 | 가요 TOP100(1~3위 시상대 + 20곡씩 쪽 넘기기), 이 매장 인기 |
| 곡 검색 | 전체·제목·가수·번호, 초성, 번호 패드 |
| 가수별 | 차트에 곡이 많은 가수부터, 가수를 누르면 그 가수 곡 |
| 애창곡 | 로그인한 회원이 ♡로 담은 곡 |
| 예약 목록 | 맨 앞으로·취소·시작 |
| 랭킹 | 명예의 전당, 지역 대항전(지역별 평균 점수), 곡별 순위 |
| 꿀팁 광장 | 전국 꿀팁 새 글·인기순, 바로 쓰기 |
| 보컬 강의 | 발성·호흡·표현·음정·기본기 강의 14개 |
| 내 기록 | 부른 횟수·최고·평균, 최근 점수와 전국 순위 |

- 반주와 코칭 자료가 있는 곡(지금은 「행복하지 말아요」)만 실제로 부른다. 나머지 차트 곡도 커버·▶ 부르기·예약 버튼은 있지만 누르면 "반주 준비 중" 안내가 뜬다.
- 차트 곡 커버는 곡마다 그린 그림이다. 진짜 커버를 쓰려면 `sing/src/data/local/_covers/<곡 번호>.jpg`를 넣는다.
- 배경 영상은 `sing/src/data/local/_backgrounds/`에 mp4·jpg를 넣으면 그것을 쓴다.

## 회원

닉네임 + 숫자 4자리 PIN. 처음 쓰는 닉네임이면 바로 만들어진다. PIN은 scrypt로만 저장하고, 로그인 토큰은 해시로 저장한다.
로그인한 채로 부르면 점수에 회원 이름·지역이 남고 내 기록에 쌓인다.

## 카운터(관리자) `#/counter`

`KIOSK_ADMIN_PIN` 환경 변수(기본 `0000`)로 들어간다. 열린 방 목록(노래 중·대기·끝), 남은 곡·시간, 지금 부르는 곡을 4초마다 새로 보고
+1곡·+3곡·+10분·+30분, 방 닫기(키오스크는 새 손님 화면으로 바뀜), 새 방 열기, 꿀팁 숨기기, 오늘 통계를 쓴다.

## 화면 흐름

1. **첫 화면**: 다섯 자리 곡 번호(키패드·숫자키, Enter=예약, P=우선예약), 제목·가수·초성 찾기, 예약 목록(시작·우선·취소), 남은 곡/시간, QR, 많이 부른 곡, 점수에 남길 이름·지역
2. **곡 정보**: 길이·BPM·음역·최고음, 키 정해서 예약, 이 곡에 나오는 기술(태그를 누르면 그 기술이 나오는 소절만), 추천 강의, 소절별 집중연습, 전국 순위, 전국 꿀팁
3. **곡 소개**: 7초 뒤 시작. 번호·제목·키·최고음, 이 곡의 포인트(누르면 강의), 꿀팁 두 개
4. **노래**: 기존 SingScreen 그대로. 아래 띠에 방 번호·남은 곡·다음 곡. 리모컨의 일시정지/계속/처음부터/키/템포/취소가 바로 먹는다
5. **점수**: 점수와 전국 순위, 점수가 낮은 소절 두 개 → 집중연습(그 소절 3회 반복) / 관련 강의. 20초 뒤 다음 곡
6. **곡·시간 다 씀**: 예약은 남고 추가 창이 뜬다(시연용 서비스 버튼)

리모컨 탭: 예약 · 예약 목록 · 조작 · 꿀팁(곡·소절 골라 쓰기, 도움돼요) · 추가(시연용 카운터)

## 강의 영상 넣기

`sing/src/features/kiosk/lessons.ts`의 각 강의 `videoUrl`에 유튜브 주소나 영상 파일 주소를 넣으면 된다. 비어 있으면 "영상 준비 중"과 따라 하기 단계만 보인다.
기술 → 강의 연결은 `coaching.ts`의 `SKILL_LESSONS`.

## API (kiosk-api.mjs)

| | |
|---|---|
| `POST /api/rooms` | 방 열기 `{mode:'songs'|'time', songs, seconds}` 기본 5곡 |
| `GET /api/rooms/:id`, `GET /api/rooms/by-code/:code` | 방 상태 |
| `GET /api/rooms/:id/events` | SSE: `state`, `command` |
| `POST/DELETE /api/rooms/:id/queue[/:qid]`, `POST …/queue/:qid/priority` | 예약·취소·우선 |
| `POST /api/rooms/:id/start-next`, `POST …/finish` | 시작(곡 1개 차감), 끝(점수 저장 → 순위) |
| `POST /api/rooms/:id/credit`, `POST …/control` | 곡·시간 추가, 리모컨 조작 |
| `GET /api/chart`, `GET /api/songs/:id/scores` | 많이 부른 곡, 전국 순위 |
| `GET/POST /api/songs/:id/tips`, `POST /api/tips/:id/like`, `GET /api/tips/feed?sort=new\|top` | 꿀팁 |
| `GET /api/rankings/hall`, `GET /api/rankings/regions` | 명예의 전당, 지역 대항전 |
| `POST /api/profiles/login` | 회원 로그인·가입 `{nickname, pin, region?}` → `{token, profile}` |
| `GET /api/me`, `GET /api/me/history`, `GET/POST /api/me/favorites`, `DELETE /api/me/favorites/:number`, `POST /api/me/logout` | 회원(Authorization: Bearer 토큰) |
| `GET /api/admin/stats`, `GET/POST /api/admin/rooms`, `DELETE /api/admin/rooms/:id`, `POST /api/admin/rooms/:id/credit`, `POST /api/admin/tips/:id/hide` | 카운터(X-Admin-Pin) |

테스트: 루트 `npm run test:kiosk`, 화면 쪽은 `sing`에서 `npm test`.

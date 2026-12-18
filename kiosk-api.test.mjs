import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createKioskStore } from './kiosk-api.mjs'

function setup(mode = 'songs') {
  let clock = 1_000_000
  const store = createKioskStore({ db: new DatabaseSync(':memory:'), now: () => clock })
  const room = store.createRoom({ mode, songs: 2, seconds: 120 })
  return { store, room, tick: (ms) => (clock += ms) }
}

test('예약, 우선예약, 취소 순서', () => {
  const { store, room } = setup()
  store.reserve(room.id, { songId: 'a' })
  store.reserve(room.id, { songId: 'b' })
  let state = store.reserve(room.id, { songId: 'c', priority: true })
  assert.deepEqual(state.queue.map((e) => e.songId), ['c', 'a', 'b'])
  state = store.prioritize(room.id, state.queue[2].id)
  assert.deepEqual(state.queue.map((e) => e.songId), ['b', 'c', 'a'])
  state = store.cancel(room.id, state.queue[1].id)
  assert.deepEqual(state.queue.map((e) => e.songId), ['b', 'a'])
})

test('곡 수 모드: 시작할 때 한 곡씩 쓰고 다 쓰면 막는다', () => {
  const { store, room } = setup()
  for (const id of ['a', 'b', 'c']) store.reserve(room.id, { songId: id, transpose: -2 })
  let state = store.startNext(room.id)
  assert.equal(state.songsLeft, 1)
  assert.equal(state.nowPlaying.songId, 'a')
  assert.equal(state.control.transpose, -2)
  assert.throws(() => store.startNext(room.id), /이미 부르는 곡/)
  const done = store.finish(room.id, { queueId: state.nowPlaying.id, score: 87, nickname: '대환', region: '부산' })
  assert.equal(done.score.rank, 1)
  state = store.startNext(room.id)
  store.finish(room.id, { queueId: state.nowPlaying.id })
  assert.equal(store.state(room.id).expired, true)
  assert.throws(() => store.startNext(room.id), /남은 곡이 없어요/)
  assert.equal(store.addCredit(room.id, { songs: 1 }).songsLeft, 1)
})

test('시간 모드: 시간이 흐르면 끝나고 추가하면 늘어난다', () => {
  const { store, room, tick } = setup('time')
  assert.equal(store.state(room.id).secondsLeft, 120)
  tick(121_000)
  assert.equal(store.state(room.id).expired, true)
  assert.equal(store.addCredit(room.id, { seconds: 600 }).secondsLeft, 600)
})

test('점수 순위와 인기 차트', () => {
  const { store } = setup()
  store.addScore({ songId: 's', score: 70, nickname: 'a' })
  store.addScore({ songId: 's', score: 95, nickname: 'b' })
  const third = store.addScore({ songId: 's', score: 80, nickname: 'c' })
  assert.equal(third.rank, 2)
  assert.deepEqual(store.topScores('s').top.map((r) => r.score), [95, 80, 70])
  assert.throws(() => store.addScore({ songId: 's', score: 101, nickname: 'x' }), /0~100/)
})

test('꿀팁: 글 검증, 좋아요 순서, 소절 거르기', () => {
  const { store } = setup()
  assert.throws(() => store.addTip('s', { nickname: 'a', body: '   ' }), /꿀팁/)
  assert.throws(() => store.addTip('s', { nickname: 'a', body: 'x'.repeat(301) }), /300자/)
  assert.throws(() => store.addTip('s', { nickname: 'a', body: '좋아요', region: '화성' }), /지역/)
  const first = store.addTip('s', { nickname: 'a', body: '첫 꿀팁', phrase: 3 })
  const second = store.addTip('s', { nickname: 'b', body: '둘째 꿀팁', region: '서울' })
  store.likeTip(second.id)
  assert.deepEqual(store.tips('s').map((t) => t.id), [second.id, first.id])
  assert.deepEqual(store.tips('s', { phrase: 5 }).map((t) => t.id), [second.id])
})

test('리모컨 조작: 키·템포 저장, 잘못된 값 거부', () => {
  const { store, room } = setup()
  assert.equal(store.control(room.id, { action: 'key', value: 3 }).state.control.transpose, 3)
  assert.equal(store.control(room.id, { action: 'tempo', value: 0.8 }).state.control.rate, 0.8)
  assert.throws(() => store.control(room.id, { action: 'key', value: 9 }), /키/)
  assert.throws(() => store.control(room.id, { action: 'explode' }), /모르는 조작/)
  assert.equal(store.state(store.roomIdByCode(room.code)).id, room.id)
})

test('회원: 처음 닉네임이면 만들고, PIN이 틀리면 막고, 점수에 이름이 남는다', () => {
  const { store, room } = setup()
  const first = store.login({ nickname: '민트', pin: '1234', region: '부산' })
  assert.equal(first.created, true)
  assert.equal(first.profile.region, '부산')
  assert.throws(() => store.login({ nickname: '민트', pin: '0000' }), /PIN/)
  assert.throws(() => store.login({ nickname: '민트', pin: '12a4' }), /숫자 4자리/)
  const again = store.login({ nickname: '민트', pin: '1234' })
  assert.equal(again.created, false)
  // 다시 로그인하면 예전 토큰은 못 쓴다
  assert.throws(() => store.me(first.token), /다시 로그인/)

  store.reserve(room.id, { songId: 'a' })
  const playing = store.startNext(room.id).nowPlaying
  const done = store.finish(room.id, { queueId: playing.id, score: 88, nickname: '아무개', token: again.token })
  assert.equal(done.score.score, 88)
  const top = store.topScores('a')
  assert.equal(top.top[0].nickname, '민트')
  assert.equal(top.top[0].region, '부산')
  const me = store.me(again.token)
  assert.equal(me.stats.plays, 1)
  assert.equal(me.stats.best, 88)
  assert.deepEqual(store.history(again.token).map((row) => [row.songId, row.score, row.rank, row.total]), [['a', 88, 1, 1]])
})

test('잘못된 토큰으로 끝내도 곡은 끝나고 손님 이름으로 남는다', () => {
  const { store, room } = setup()
  store.reserve(room.id, { songId: 'a' })
  const playing = store.startNext(room.id).nowPlaying
  const done = store.finish(room.id, { queueId: playing.id, score: 70, nickname: '손님', token: 'x'.repeat(30) })
  assert.equal(done.state.nowPlaying, null)
  assert.equal(store.topScores('a').top[0].nickname, '손님')
})

test('애창곡: 곡 번호로 담고 빼고, 중복은 한 번만', () => {
  const { store } = setup()
  const { token } = store.login({ nickname: '하늘', pin: '0101' })
  store.addFavorite(token, { number: 14260, title: '행복하지 말아요', artist: 'MC THE MAX' })
  store.addFavorite(token, { number: 14260, title: '행복하지 말아요', artist: 'MC THE MAX' })
  let list = store.addFavorite(token, { number: 46009, title: '어디에도', artist: 'MC THE MAX' })
  assert.deepEqual(list.map((row) => row.number).sort(), [14260, 46009])
  list = store.removeFavorite(token, '14260')
  assert.deepEqual(list.map((row) => row.number), [46009])
  assert.equal(store.me(token).stats.favorites, 1)
})

test('명예의 전당, 지역 대항전, 꿀팁 모아보기, 카운터 통계', () => {
  const { store, room } = setup()
  store.addScore({ songId: 'a', score: 90, nickname: '가', region: '서울' })
  store.addScore({ songId: 'b', score: 70, nickname: '나', region: '서울' })
  store.addScore({ songId: 'a', score: 95, nickname: '다', region: '부산' })
  assert.deepEqual(store.hallOfFame(2).map((row) => row.score), [95, 90])
  assert.deepEqual(store.regionStats().map((row) => [row.region, row.plays, row.average]), [['부산', 1, 95], ['서울', 2, 80]])
  const tip = store.addTip('a', { nickname: '가', body: '숨 미리 쉬기' })
  store.addTip('b', { nickname: '나', body: '턱 힘 빼기' })
  store.likeTip(tip.id)
  assert.equal(store.tipsFeed({ sort: 'top' })[0].id, tip.id)
  assert.equal(store.tipsFeed({ sort: 'new' })[0].body, '턱 힘 빼기')
  store.hideTip(tip.id)
  assert.equal(store.tipsFeed().length, 1)
  const stats = store.stats()
  assert.equal(stats.openRooms, 1)
  assert.equal(store.openRooms()[0].id, room.id)
})

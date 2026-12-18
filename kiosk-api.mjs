/**
 * 노래방 키오스크 API (Node 내장 SQLite).
 *
 * 방(키오스크 한 대) 하나가 예약 목록, 남은 곡 수·시간, 지금 부르는 곡, 리모컨 조작 상태를 가진다.
 * 점수와 곡별 꿀팁은 방과 상관없이 곡 id로 쌓여 전국 순위와 커뮤니티가 된다.
 * 곡 목록은 앱(sing/src/data/songs.ts)이 가지고 있고, 서버는 곡 id만 저장한다.
 *
 * 키오스크 화면은 GET /api/rooms/:id/events(SSE)로 방 상태와 리모컨 명령을 받는다.
 *
 * 회원: 닉네임 + 4자리 PIN으로 들어온다(POST /api/profiles/login). 받은 토큰을 Authorization: Bearer로 보내면
 * 애창곡(곡 번호로 저장), 내 기록, 점수에 내 이름 남기기를 쓸 수 있다. PIN은 scrypt로만 저장한다.
 * 카운터(관리자): X-Admin-Pin 머리글이 KIOSK_ADMIN_PIN(기본 0000)과 같아야 방 목록·열기·닫기·통계를 쓸 수 있다.
 */
import { createHash, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'

const MAX_BODY = 8 * 1024
const SONG_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const REGIONS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
/** 처음 방을 열 때 주는 기본값. 시연에서는 곡 수 모드로 5곡을 넣어 둔다 */
const DEFAULT_CREDIT = { mode: 'songs', songs: 5, seconds: 30 * 60 }
const CONTROL_ACTIONS = ['pause', 'resume', 'stop', 'restart', 'key', 'tempo', 'view']

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS kiosk_rooms (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('songs', 'time')),
  songs_left INTEGER NOT NULL DEFAULT 0,
  ends_at INTEGER,
  transpose INTEGER NOT NULL DEFAULT 0,
  rate REAL NOT NULL DEFAULT 1,
  paused INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  closed_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS kiosk_rooms_open_code ON kiosk_rooms(code) WHERE closed_at IS NULL;
CREATE TABLE IF NOT EXISTS kiosk_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id TEXT NOT NULL REFERENCES kiosk_rooms(id),
  song_id TEXT NOT NULL,
  position REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'playing', 'done', 'canceled')),
  transpose INTEGER NOT NULL DEFAULT 0,
  rate REAL NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS kiosk_queue_room ON kiosk_queue(room_id, status, position);
CREATE TABLE IF NOT EXISTS kiosk_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id TEXT NOT NULL,
  room_id TEXT,
  nickname TEXT NOT NULL,
  region TEXT,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  transpose INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS kiosk_scores_song ON kiosk_scores(song_id, score DESC);
CREATE TABLE IF NOT EXISTS kiosk_tips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id TEXT NOT NULL,
  phrase INTEGER,
  nickname TEXT NOT NULL,
  region TEXT,
  body TEXT NOT NULL,
  likes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS kiosk_tips_song ON kiosk_tips(song_id, hidden, likes DESC);
CREATE TABLE IF NOT EXISTS kiosk_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL UNIQUE COLLATE NOCASE,
  region TEXT,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  token_hash TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER
);
CREATE TABLE IF NOT EXISTS kiosk_favorites (
  profile_id INTEGER NOT NULL REFERENCES kiosk_profiles(id),
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, number)
);
`

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** 화면에 보일 짧은 글. 제어 문자를 지우고 앞뒤 공백을 자른다. */
function cleanText(value, max, name) {
  if (typeof value !== 'string') throw new HttpError(400, `${name}을(를) 적어 주세요.`)
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()
  if (!text) throw new HttpError(400, `${name}을(를) 적어 주세요.`)
  if (text.length > max) throw new HttpError(400, `${name}은(는) ${max}자까지 쓸 수 있어요.`)
  return text
}

function songIdOf(value) {
  if (typeof value !== 'string' || !SONG_ID.test(value)) throw new HttpError(400, '곡 id가 올바르지 않아요.')
  return value
}

function regionOf(value) {
  if (value === undefined || value === null || value === '') return null
  if (!REGIONS.includes(value)) throw new HttpError(400, '지역을 목록에서 골라 주세요.')
  return value
}

function intIn(value, min, max, name) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < min || number > max) throw new HttpError(400, `${name}은(는) ${min}~${max} 사이 정수예요.`)
  return number
}

/**
 * @param {{ db: import('node:sqlite').DatabaseSync, now?: () => number }} options
 */
export function createKioskStore({ db, now = () => Date.now() }) {
  db.exec(SCHEMA)
  const q = (sql) => db.prepare(sql)
  // 예전 DB에는 점수에 회원 칸이 없다
  if (!q('PRAGMA table_info(kiosk_scores)').all().some((column) => column.name === 'profile_id')) {
    db.exec('ALTER TABLE kiosk_scores ADD COLUMN profile_id INTEGER')
  }

  const roomRow = q('SELECT * FROM kiosk_rooms WHERE id = ?')
  const roomByCode = q('SELECT id FROM kiosk_rooms WHERE code = ? AND closed_at IS NULL')
  const queueRows = q("SELECT * FROM kiosk_queue WHERE room_id = ? AND status IN ('queued', 'playing') ORDER BY status = 'playing' DESC, position, id")

  function getRoom(id) {
    const row = roomRow.get(id)
    if (!row || row.closed_at) throw new HttpError(404, '방을 찾을 수 없어요.')
    return row
  }

  function remaining(room) {
    if (room.mode === 'songs') return { songsLeft: room.songs_left, secondsLeft: null }
    return { songsLeft: null, secondsLeft: Math.max(0, Math.round(((room.ends_at ?? 0) - now()) / 1000)) }
  }

  function state(id) {
    const room = getRoom(id)
    const rows = queueRows.all(id)
    const entry = (row) => ({ id: row.id, songId: row.song_id, transpose: row.transpose, rate: row.rate })
    const playing = rows.find((row) => row.status === 'playing')
    const left = remaining(room)
    return {
      id: room.id,
      code: room.code,
      mode: room.mode,
      ...left,
      expired: room.mode === 'songs' ? left.songsLeft <= 0 && !playing : left.secondsLeft <= 0,
      queue: rows.filter((row) => row.status === 'queued').map(entry),
      nowPlaying: playing ? { ...entry(playing), startedAt: playing.started_at } : null,
      control: { transpose: room.transpose, rate: room.rate, paused: Boolean(room.paused) },
    }
  }

  function newCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
      const code = String(randomInt(1000, 10000))
      if (!roomByCode.get(code)) return code
    }
    throw new HttpError(503, '빈 방 번호가 없어요. 잠시 뒤 다시 시도해 주세요.')
  }

  function createRoom({ mode = DEFAULT_CREDIT.mode, songs, seconds } = {}) {
    if (!['songs', 'time'].includes(mode)) throw new HttpError(400, '모드는 songs 또는 time이에요.')
    const id = randomUUID()
    const songsLeft = mode === 'songs' ? intIn(songs ?? DEFAULT_CREDIT.songs, 0, 999, '곡 수') : 0
    const endsAt = mode === 'time' ? now() + intIn(seconds ?? DEFAULT_CREDIT.seconds, 0, 24 * 3600, '시간(초)') * 1000 : null
    q('INSERT INTO kiosk_rooms (id, code, mode, songs_left, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id, newCode(), mode, songsLeft, endsAt, now(),
    )
    return state(id)
  }

  function roomIdByCode(code) {
    const row = roomByCode.get(String(code))
    if (!row) throw new HttpError(404, '그 번호의 방이 없어요.')
    return row.id
  }

  function nextPosition(roomId, front) {
    const row = q(`SELECT ${front ? 'MIN' : 'MAX'}(position) AS p FROM kiosk_queue WHERE room_id = ? AND status = 'queued'`).get(roomId)
    if (row.p === null) return 1
    return front ? row.p - 1 : row.p + 1
  }

  function reserve(roomId, { songId, priority = false, transpose = 0, rate = 1 }) {
    getRoom(roomId)
    const count = q("SELECT COUNT(*) AS n FROM kiosk_queue WHERE room_id = ? AND status = 'queued'").get(roomId).n
    if (count >= 50) throw new HttpError(409, '예약은 50곡까지예요.')
    const key = intIn(transpose, -6, 6, '키')
    const tempo = Number(rate)
    if (!(tempo >= 0.5 && tempo <= 1.5)) throw new HttpError(400, '템포는 0.5~1.5배예요.')
    q('INSERT INTO kiosk_queue (room_id, song_id, position, status, transpose, rate, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      roomId, songIdOf(songId), nextPosition(roomId, Boolean(priority)), 'queued', key, tempo, now(),
    )
    return state(roomId)
  }

  function queued(roomId, queueId) {
    const row = q("SELECT * FROM kiosk_queue WHERE id = ? AND room_id = ? AND status = 'queued'").get(Number(queueId), roomId)
    if (!row) throw new HttpError(404, '예약을 찾을 수 없어요.')
    return row
  }

  function cancel(roomId, queueId) {
    queued(roomId, queueId)
    q("UPDATE kiosk_queue SET status = 'canceled', ended_at = ? WHERE id = ?").run(now(), Number(queueId))
    return state(roomId)
  }

  function prioritize(roomId, queueId) {
    queued(roomId, queueId)
    q('UPDATE kiosk_queue SET position = ? WHERE id = ?').run(nextPosition(roomId, true), Number(queueId))
    return state(roomId)
  }

  /** 예약 맨 앞 곡을 시작한다. 곡 수 모드면 한 곡을 쓴다. */
  function startNext(roomId) {
    const room = getRoom(roomId)
    const current = state(roomId)
    if (current.nowPlaying) throw new HttpError(409, '이미 부르는 곡이 있어요.')
    if (current.expired) throw new HttpError(402, room.mode === 'songs' ? '남은 곡이 없어요.' : '남은 시간이 없어요.')
    const next = current.queue[0]
    if (!next) throw new HttpError(409, '예약한 곡이 없어요.')
    db.exec('BEGIN')
    try {
      q("UPDATE kiosk_queue SET status = 'playing', started_at = ? WHERE id = ?").run(now(), next.id)
      if (room.mode === 'songs') q('UPDATE kiosk_rooms SET songs_left = songs_left - 1 WHERE id = ?').run(roomId)
      q('UPDATE kiosk_rooms SET transpose = ?, rate = ?, paused = 0 WHERE id = ?').run(next.transpose, next.rate, roomId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return state(roomId)
  }

  /** 부르던 곡을 끝낸다. 점수가 있으면 순위에 남긴다. */
  function finish(roomId, { queueId, score, nickname, region, token }) {
    getRoom(roomId)
    // 로그인이 풀렸어도 곡은 끝내고, 점수만 손님 이름으로 남긴다
    let profile = null
    try {
      profile = token ? profileByToken(token) : null
    } catch {
      profile = null
    }
    const row = q("SELECT * FROM kiosk_queue WHERE id = ? AND room_id = ? AND status = 'playing'").get(Number(queueId), roomId)
    if (!row) throw new HttpError(404, '부르는 중인 곡이 아니에요.')
    q("UPDATE kiosk_queue SET status = 'done', ended_at = ? WHERE id = ?").run(now(), row.id)
    q('UPDATE kiosk_rooms SET paused = 0 WHERE id = ?').run(roomId)
    let saved = null
    if (score !== undefined && score !== null) {
      saved = addScore({
        songId: row.song_id,
        roomId,
        score,
        nickname: profile?.nickname ?? (nickname || '손님'),
        region: profile ? profile.region : region,
        transpose: row.transpose,
        profileId: profile?.id ?? null,
      })
    }
    return { state: state(roomId), score: saved }
  }

  function addCredit(roomId, { songs, seconds }) {
    const room = getRoom(roomId)
    if (room.mode === 'songs') {
      q('UPDATE kiosk_rooms SET songs_left = songs_left + ? WHERE id = ?').run(intIn(songs ?? 1, 1, 99, '추가 곡 수'), roomId)
    } else {
      const add = intIn(seconds ?? 600, 60, 4 * 3600, '추가 시간(초)') * 1000
      q('UPDATE kiosk_rooms SET ends_at = MAX(ends_at, ?) + ? WHERE id = ?').run(now(), add, roomId)
    }
    return state(roomId)
  }

  /** 리모컨 조작. 키와 템포, 일시정지 상태는 방에 저장하고, 나머지는 키오스크로 보내기만 한다. */
  function control(roomId, { action, value }) {
    getRoom(roomId)
    if (!CONTROL_ACTIONS.includes(action)) throw new HttpError(400, '모르는 조작이에요.')
    if (action === 'key') q('UPDATE kiosk_rooms SET transpose = ? WHERE id = ?').run(intIn(value, -6, 6, '키'), roomId)
    if (action === 'tempo') {
      const rate = Number(value)
      if (!(rate >= 0.5 && rate <= 1.5)) throw new HttpError(400, '템포는 0.5~1.5배예요.')
      q('UPDATE kiosk_rooms SET rate = ? WHERE id = ?').run(rate, roomId)
    }
    if (action === 'view') intIn(value, 0, 3, '보기')
    if (action === 'pause' || action === 'resume') q('UPDATE kiosk_rooms SET paused = ? WHERE id = ?').run(action === 'pause' ? 1 : 0, roomId)
    if (action === 'stop') {
      q("UPDATE kiosk_queue SET status = 'done', ended_at = ? WHERE room_id = ? AND status = 'playing'").run(now(), roomId)
    }
    return { state: state(roomId), command: { action, value: value ?? null } }
  }

  function close(roomId) {
    getRoom(roomId)
    q('UPDATE kiosk_rooms SET closed_at = ? WHERE id = ?').run(now(), roomId)
    return { ok: true }
  }

  function addScore({ songId, roomId = null, score, nickname, region, transpose = 0, profileId = null }) {
    const value = intIn(Math.round(Number(score)), 0, 100, '점수')
    const name = cleanText(nickname, 12, '닉네임')
    const info = q('INSERT INTO kiosk_scores (song_id, room_id, nickname, region, score, transpose, created_at, profile_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      songIdOf(songId), roomId, name, regionOf(region), value, intIn(transpose, -6, 6, '키'), now(), profileId,
    )
    const rank = q('SELECT COUNT(*) + 1 AS r FROM kiosk_scores WHERE song_id = ? AND score > ?').get(songId, value).r
    const total = q('SELECT COUNT(*) AS n FROM kiosk_scores WHERE song_id = ?').get(songId).n
    return { id: Number(info.lastInsertRowid), score: value, rank, total }
  }

  function topScores(songId, limit = 10) {
    const rows = q('SELECT nickname, region, score, transpose, created_at FROM kiosk_scores WHERE song_id = ? ORDER BY score DESC, created_at ASC LIMIT ?').all(
      songIdOf(songId), intIn(limit, 1, 50, '개수'),
    )
    const total = q('SELECT COUNT(*) AS n, ROUND(AVG(score)) AS avg FROM kiosk_scores WHERE song_id = ?').get(songId)
    return { songId, total: total.n, average: total.avg, top: rows.map((r) => ({ nickname: r.nickname, region: r.region, score: r.score, transpose: r.transpose, at: r.created_at })) }
  }

  /** 인기 차트: 많이 부른 곡 순서(끝까지 부른 곡만 센다) */
  function chart(limit = 10) {
    return q("SELECT song_id AS songId, COUNT(*) AS plays FROM kiosk_queue WHERE status = 'done' GROUP BY song_id ORDER BY plays DESC, MAX(ended_at) DESC LIMIT ?").all(
      intIn(limit, 1, 50, '개수'),
    )
  }

  function tips(songId, { phrase, limit = 20 } = {}) {
    const params = [songIdOf(songId)]
    let where = 'song_id = ? AND hidden = 0'
    if (phrase !== undefined && phrase !== null && phrase !== '') {
      where += ' AND (phrase = ? OR phrase IS NULL)'
      params.push(intIn(phrase, 0, 999, '소절'))
    }
    return q(`SELECT id, phrase, nickname, region, body, likes, created_at AS at FROM kiosk_tips WHERE ${where} ORDER BY likes DESC, created_at DESC LIMIT ?`).all(
      ...params, intIn(limit, 1, 50, '개수'),
    )
  }

  function addTip(songId, { nickname, region, body, phrase }) {
    const info = q('INSERT INTO kiosk_tips (song_id, phrase, nickname, region, body, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      songIdOf(songId),
      phrase === undefined || phrase === null || phrase === '' ? null : intIn(phrase, 0, 999, '소절'),
      cleanText(nickname, 12, '닉네임'),
      regionOf(region),
      cleanText(body, 300, '꿀팁'),
      now(),
    )
    return q('SELECT id, phrase, nickname, region, body, likes, created_at AS at FROM kiosk_tips WHERE id = ?').get(info.lastInsertRowid)
  }

  function likeTip(tipId) {
    const info = q('UPDATE kiosk_tips SET likes = likes + 1 WHERE id = ? AND hidden = 0').run(Number(tipId))
    if (info.changes === 0) throw new HttpError(404, '꿀팁을 찾을 수 없어요.')
    return q('SELECT id, likes FROM kiosk_tips WHERE id = ?').get(Number(tipId))
  }

  /** 모든 곡의 꿀팁. sort=new(새 글) | top(도움돼요 순) */
  function tipsFeed({ sort = 'new', limit = 30 } = {}) {
    const order = sort === 'top' ? 'likes DESC, created_at DESC, id DESC' : 'created_at DESC, id DESC'
    return q(`SELECT id, song_id AS songId, phrase, nickname, region, body, likes, created_at AS at FROM kiosk_tips WHERE hidden = 0 ORDER BY ${order} LIMIT ?`).all(
      intIn(limit, 1, 100, '개수'),
    )
  }

  // ---------- 순위 ----------
  /** 명예의 전당: 곡과 상관없이 높은 점수 */
  function hallOfFame(limit = 20) {
    return q('SELECT song_id AS songId, nickname, region, score, created_at AS at FROM kiosk_scores ORDER BY score DESC, created_at ASC LIMIT ?').all(
      intIn(limit, 1, 100, '개수'),
    )
  }

  /** 지역 대항전: 지역마다 부른 횟수, 평균, 최고 점수 */
  function regionStats() {
    return q('SELECT region, COUNT(*) AS plays, ROUND(AVG(score), 1) AS average, MAX(score) AS best FROM kiosk_scores WHERE region IS NOT NULL GROUP BY region ORDER BY average DESC, plays DESC').all()
  }

  // ---------- 회원 ----------
  const hashPin = (pin, salt) => scryptSync(pin, salt, 32).toString('hex')
  const hashToken = (token) => createHash('sha256').update(token).digest('hex')
  const publicProfile = (row) => ({ id: row.id, nickname: row.nickname, region: row.region })

  /** 닉네임과 PIN으로 들어온다. 처음 쓰는 닉네임이면 회원을 만든다. */
  function login({ nickname, pin, region }) {
    const name = cleanText(nickname, 12, '닉네임')
    if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) throw new HttpError(400, 'PIN은 숫자 4자리예요.')
    let row = q('SELECT * FROM kiosk_profiles WHERE nickname = ?').get(name)
    let created = false
    if (row) {
      const expected = Buffer.from(row.pin_hash, 'hex')
      const actual = Buffer.from(hashPin(pin, row.pin_salt), 'hex')
      if (!timingSafeEqual(expected, actual)) throw new HttpError(401, '닉네임이나 PIN이 맞지 않아요.')
      if (region !== undefined && region !== '') q('UPDATE kiosk_profiles SET region = ? WHERE id = ?').run(regionOf(region), row.id)
    } else {
      const salt = randomBytes(16).toString('hex')
      const info = q('INSERT INTO kiosk_profiles (nickname, region, pin_salt, pin_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
        name, regionOf(region), salt, hashPin(pin, salt), now(),
      )
      row = { id: Number(info.lastInsertRowid) }
      created = true
    }
    const token = randomBytes(24).toString('base64url')
    q('UPDATE kiosk_profiles SET token_hash = ?, last_seen_at = ? WHERE id = ?').run(hashToken(token), now(), row.id)
    return { token, created, profile: publicProfile(q('SELECT * FROM kiosk_profiles WHERE id = ?').get(row.id)) }
  }

  function profileByToken(token) {
    if (typeof token !== 'string' || token.length < 16) throw new HttpError(401, '다시 로그인해 주세요.')
    const row = q('SELECT * FROM kiosk_profiles WHERE token_hash = ?').get(hashToken(token))
    if (!row) throw new HttpError(401, '다시 로그인해 주세요.')
    return row
  }

  function logout(token) {
    const row = profileByToken(token)
    q('UPDATE kiosk_profiles SET token_hash = NULL WHERE id = ?').run(row.id)
    return { ok: true }
  }

  function me(token) {
    const row = profileByToken(token)
    const stats = q('SELECT COUNT(*) AS plays, MAX(score) AS best, ROUND(AVG(score), 1) AS average, COUNT(DISTINCT song_id) AS songs FROM kiosk_scores WHERE profile_id = ?').get(row.id)
    const favorites = q('SELECT COUNT(*) AS n FROM kiosk_favorites WHERE profile_id = ?').get(row.id).n
    return { profile: publicProfile(row), stats: { ...stats, favorites } }
  }

  /** 내 기록: 최근 점수와 그 곡에서의 지금 순위 */
  function history(token, limit = 20) {
    const row = profileByToken(token)
    return q(
      `SELECT s.id, s.song_id AS songId, s.score, s.transpose, s.created_at AS at,
        (SELECT COUNT(*) + 1 FROM kiosk_scores o WHERE o.song_id = s.song_id AND o.score > s.score) AS rank,
        (SELECT COUNT(*) FROM kiosk_scores o WHERE o.song_id = s.song_id) AS total
       FROM kiosk_scores s WHERE s.profile_id = ? ORDER BY s.created_at DESC LIMIT ?`,
    ).all(row.id, intIn(limit, 1, 100, '개수'))
  }

  function favorites(token) {
    const row = profileByToken(token)
    return q('SELECT number, title, artist, created_at AS at FROM kiosk_favorites WHERE profile_id = ? ORDER BY created_at DESC').all(row.id)
  }

  function addFavorite(token, { number, title, artist }) {
    const row = profileByToken(token)
    const count = q('SELECT COUNT(*) AS n FROM kiosk_favorites WHERE profile_id = ?').get(row.id).n
    if (count >= 200) throw new HttpError(409, '애창곡은 200곡까지 담을 수 있어요.')
    q('INSERT OR IGNORE INTO kiosk_favorites (profile_id, number, title, artist, created_at) VALUES (?, ?, ?, ?, ?)').run(
      row.id, intIn(number, 1, 999999, '곡 번호'), cleanText(title, 120, '곡 제목'), cleanText(artist, 80, '가수'), now(),
    )
    return favorites(token)
  }

  function removeFavorite(token, number) {
    const row = profileByToken(token)
    q('DELETE FROM kiosk_favorites WHERE profile_id = ? AND number = ?').run(row.id, intIn(number, 1, 999999, '곡 번호'))
    return favorites(token)
  }

  // ---------- 카운터 ----------
  function openRooms() {
    return q('SELECT id, created_at FROM kiosk_rooms WHERE closed_at IS NULL ORDER BY created_at DESC').all().map((row) => ({ ...state(row.id), createdAt: row.created_at }))
  }

  function stats() {
    const dayStart = new Date(now())
    dayStart.setHours(0, 0, 0, 0)
    const since = dayStart.getTime()
    return {
      openRooms: q('SELECT COUNT(*) AS n FROM kiosk_rooms WHERE closed_at IS NULL').get().n,
      playsToday: q("SELECT COUNT(*) AS n FROM kiosk_queue WHERE status = 'done' AND ended_at >= ?").get(since).n,
      scoresToday: q('SELECT COUNT(*) AS n FROM kiosk_scores WHERE created_at >= ?').get(since).n,
      members: q('SELECT COUNT(*) AS n FROM kiosk_profiles').get().n,
      tips: q('SELECT COUNT(*) AS n FROM kiosk_tips WHERE hidden = 0').get().n,
    }
  }

  function hideTip(tipId) {
    const info = q('UPDATE kiosk_tips SET hidden = 1 WHERE id = ?').run(Number(tipId))
    if (info.changes === 0) throw new HttpError(404, '꿀팁을 찾을 수 없어요.')
    return { ok: true }
  }

  return {
    createRoom, roomIdByCode, state, reserve, cancel, prioritize, startNext, finish, addCredit, control, close,
    addScore, topScores, chart, tips, addTip, likeTip, tipsFeed, hallOfFame, regionStats,
    login, logout, me, history, favorites, addFavorite, removeFavorite, openRooms, stats, hideTip, regions: REGIONS,
  }
}

/**
 * HTTP 처리기. /api/로 시작하는 요청을 받아 처리했으면 true를 돌려준다.
 * @param {{ db: import('node:sqlite').DatabaseSync, now?: () => number }} options
 */
export function createKioskApi(options) {
  const store = createKioskStore(options)
  const adminPin = String(options.adminPin ?? process.env.KIOSK_ADMIN_PIN ?? '0000')
  const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
  function requireAdmin(req) {
    const given = String(req.headers['x-admin-pin'] ?? '')
    const a = createHash('sha256').update(given).digest()
    const b = createHash('sha256').update(adminPin).digest()
    if (!timingSafeEqual(a, b)) throw new HttpError(403, '카운터 PIN이 맞지 않아요.')
  }
  /** 방마다 열려 있는 SSE 연결 */
  const listeners = new Map()

  function broadcast(roomId, event, data) {
    for (const res of listeners.get(roomId) ?? []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  function send(res, status, body) {
    const text = JSON.stringify(body)
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text) })
    res.end(text)
  }

  async function readJson(req) {
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > MAX_BODY) throw new HttpError(413, '요청이 너무 커요.')
      chunks.push(chunk)
    }
    if (size === 0) return {}
    try {
      const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return value && typeof value === 'object' ? value : {}
    } catch {
      throw new HttpError(400, 'JSON 형식이 아니에요.')
    }
  }

  function events(req, res, roomId) {
    const initial = store.state(roomId)
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
    res.write(`event: state\ndata: ${JSON.stringify(initial)}\n\n`)
    const set = listeners.get(roomId) ?? new Set()
    set.add(res)
    listeners.set(roomId, set)
    // 남은 시간이 흐르는 방은 10초마다 상태를 다시 보낸다(연결이 끊기지 않게 하는 역할도 한다)
    const timer = setInterval(() => {
      try {
        res.write(`event: state\ndata: ${JSON.stringify(store.state(roomId))}\n\n`)
      } catch {
        clearInterval(timer)
      }
    }, 10_000)
    req.on('close', () => {
      clearInterval(timer)
      set.delete(res)
    })
  }

  /** 방 상태를 바꾸는 요청 뒤에 모든 화면에 새 상태를 보낸다 */
  function changed(roomId, body) {
    broadcast(roomId, 'state', body.state ?? body)
    return body
  }

  return async function handle(req, res, url) {
    if (!url.pathname.startsWith('/api/')) return false
    const parts = url.pathname.slice(5).split('/').filter(Boolean).map(decodeURIComponent)
    const method = req.method
    try {
      const [head, id, sub, subId, action] = parts
      if (head === 'regions' && method === 'GET') return send(res, 200, store.regions), true
      if (head === 'chart' && method === 'GET') return send(res, 200, store.chart(url.searchParams.get('limit') ?? 10)), true
      if (head === 'rankings' && id === 'hall' && method === 'GET') return send(res, 200, store.hallOfFame(url.searchParams.get('limit') ?? 20)), true
      if (head === 'rankings' && id === 'regions' && method === 'GET') return send(res, 200, store.regionStats()), true
      if (head === 'tips' && id === 'feed' && method === 'GET') {
        return send(res, 200, store.tipsFeed({ sort: url.searchParams.get('sort') ?? 'new', limit: url.searchParams.get('limit') ?? 30 })), true
      }
      if (head === 'profiles' && id === 'login' && method === 'POST') return send(res, 200, store.login(await readJson(req))), true
      if (head === 'me') {
        const token = bearer(req)
        if (!id && method === 'GET') return send(res, 200, store.me(token)), true
        if (id === 'logout' && method === 'POST') return send(res, 200, store.logout(token)), true
        if (id === 'history' && method === 'GET') return send(res, 200, store.history(token, url.searchParams.get('limit') ?? 20)), true
        if (id === 'favorites' && !sub && method === 'GET') return send(res, 200, store.favorites(token)), true
        if (id === 'favorites' && !sub && method === 'POST') return send(res, 200, store.addFavorite(token, await readJson(req))), true
        if (id === 'favorites' && sub && method === 'DELETE') return send(res, 200, store.removeFavorite(token, sub)), true
      }
      if (head === 'admin') {
        requireAdmin(req)
        if (id === 'stats' && method === 'GET') return send(res, 200, store.stats()), true
        if (id === 'rooms' && !sub && method === 'GET') return send(res, 200, store.openRooms()), true
        if (id === 'rooms' && !sub && method === 'POST') return send(res, 201, store.createRoom(await readJson(req))), true
        if (id === 'rooms' && sub && !subId && method === 'DELETE') {
          const result = store.close(sub)
          broadcast(sub, 'closed', { id: sub })
          return send(res, 200, result), true
        }
        if (id === 'rooms' && sub && subId === 'credit' && method === 'POST') return send(res, 200, changed(sub, store.addCredit(sub, await readJson(req)))), true
        if (id === 'tips' && sub && subId === 'hide' && method === 'POST') return send(res, 200, store.hideTip(sub)), true
      }
      if (head === 'rooms') {
        if (!id && method === 'POST') return send(res, 201, store.createRoom(await readJson(req))), true
        if (id === 'by-code' && sub && method === 'GET') return send(res, 200, store.state(store.roomIdByCode(sub))), true
        if (id && !sub && method === 'GET') return send(res, 200, store.state(id)), true
        if (id && !sub && method === 'DELETE') return send(res, 200, store.close(id)), true
        if (id && sub === 'events' && method === 'GET') return events(req, res, id), true
        if (id && sub === 'queue' && !subId && method === 'POST') return send(res, 200, changed(id, store.reserve(id, await readJson(req)))), true
        if (id && sub === 'queue' && subId && !action && method === 'DELETE') return send(res, 200, changed(id, store.cancel(id, subId))), true
        if (id && sub === 'queue' && subId && action === 'priority' && method === 'POST') return send(res, 200, changed(id, store.prioritize(id, subId))), true
        if (id && sub === 'start-next' && method === 'POST') return send(res, 200, changed(id, store.startNext(id))), true
        if (id && sub === 'finish' && method === 'POST') return send(res, 200, changed(id, store.finish(id, await readJson(req)))), true
        if (id && sub === 'credit' && method === 'POST') return send(res, 200, changed(id, store.addCredit(id, await readJson(req)))), true
        if (id && sub === 'control' && method === 'POST') {
          const result = store.control(id, await readJson(req))
          broadcast(id, 'command', result.command)
          return send(res, 200, changed(id, result)), true
        }
      }
      if (head === 'songs' && id) {
        if (sub === 'scores' && method === 'GET') return send(res, 200, store.topScores(id, url.searchParams.get('limit') ?? 10)), true
        if (sub === 'tips' && method === 'GET') {
          return send(res, 200, store.tips(id, { phrase: url.searchParams.get('phrase'), limit: url.searchParams.get('limit') ?? 20 })), true
        }
        if (sub === 'tips' && method === 'POST') return send(res, 201, store.addTip(id, await readJson(req))), true
      }
      if (head === 'tips' && id && sub === 'like' && method === 'POST') return send(res, 200, store.likeTip(id)), true
      return send(res, 404, { error: '없는 주소예요.' }), true
    } catch (error) {
      if (error instanceof HttpError) return send(res, error.status, { error: error.message }), true
      console.error(error)
      return send(res, 500, { error: '서버에서 문제가 생겼어요.' }), true
    }
  }
}

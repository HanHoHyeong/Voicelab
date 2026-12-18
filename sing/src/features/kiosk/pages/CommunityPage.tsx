import { useCallback, useEffect, useMemo, useState } from 'react'
import { SONGS } from '../../../data/songs'
import { api, likedTips, rememberLike, type FeedTip } from '../api'
import { kSongOf } from '../catalog'
import { useKiosk } from '../context'
import { CoverArt } from '../CoverArt'
import { Empty, PageHead, Tabs } from '../ui'

const REGIONS = ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']

type Sort = 'new' | 'top'

export function CommunityPage() {
  const { member, guest, notify, openSong } = useKiosk()
  const [sort, setSort] = useState<Sort>('new')
  const [tips, setTips] = useState<FeedTip[] | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [liked, setLiked] = useState(likedTips)
  const ready = useMemo(() => SONGS.map((song) => ({ id: song.id, title: song.title, phrases: song.phrases })), [])
  const [songId, setSongId] = useState(ready[0]?.id ?? '')
  const [phrase, setPhrase] = useState('')
  const [body, setBody] = useState('')
  const [region, setRegion] = useState(member?.profile.region ?? guest.region)
  const nickname = member?.profile.nickname ?? guest.nickname

  useEffect(() => {
    let alive = true
    api
      .tipsFeed(sort, 40)
      .then((rows) => alive && setTips(rows))
      .catch(() => alive && setTips([]))
    return () => {
      alive = false
    }
  }, [sort, refresh])

  const like = useCallback(
    (tip: FeedTip) => {
      if (liked.has(tip.id)) return
      api
        .likeTip(tip.id)
        .then(({ likes }) => {
          rememberLike(tip.id)
          setLiked(likedTips())
          setTips((current) => current?.map((row) => (row.id === tip.id ? { ...row, likes } : row)) ?? null)
        })
        .catch(() => notify('지금은 누를 수 없어요.'))
    },
    [liked, notify],
  )

  const submit = () => {
    api
      .addTip(songId, { nickname, region: region || undefined, body, phrase: phrase === '' ? undefined : Number(phrase) })
      .then(() => {
        setBody('')
        setSort('new')
        setRefresh((n) => n + 1)
        notify('꿀팁을 올렸어요')
      })
      .catch((cause: unknown) => notify(cause instanceof Error ? cause.message : '올리지 못했어요.'))
  }
  const song = ready.find((item) => item.id === songId)

  return (
    <div className="kq-page kq-community">
      <PageHead title="꿀팁 광장" sub="전국 사람들이 남긴 부르는 요령. 도움이 되면 눌러 주세요">
        <Tabs<Sort>
          value={sort}
          options={[
            { id: 'new', label: '새 글' },
            { id: 'top', label: '도움돼요 많은 순' },
          ]}
          onChange={setSort}
        />
      </PageHead>
      <div className="kq-community__cols">
        <section>
          {tips === null ? (
            <p className="kq-muted">불러오는 중…</p>
          ) : tips.length === 0 ? (
            <Empty title="아직 꿀팁이 없어요">오른쪽에서 첫 꿀팁을 남겨 보세요.</Empty>
          ) : (
            <ul className="kq-feed">
              {tips.map((tip) => {
                const tipSong = kSongOf(tip.songId)
                return (
                  <li key={tip.id}>
                    {tipSong && (
                      <button type="button" className="kq-feed__song" onClick={() => openSong(tipSong)}>
                        <CoverArt song={tipSong} showText={false} />
                        <span>
                          <b>{tipSong.title}</b>
                          {tip.phrase !== null && <small>소절 {tip.phrase + 1}</small>}
                        </span>
                      </button>
                    )}
                    <p className="kq-feed__body">{tip.body}</p>
                    <p className="kq-feed__meta">
                      <span>
                        {tip.nickname}
                        {tip.region && ` · ${tip.region}`} · {new Date(tip.at).toLocaleDateString('ko-KR')}
                      </span>
                      <button type="button" aria-pressed={liked.has(tip.id)} disabled={liked.has(tip.id)} onClick={() => like(tip)}>
                        👍 도움돼요 {tip.likes}
                      </button>
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <aside className="kq-glass kq-tipform">
          <h2 className="kq-h">꿀팁 남기기</h2>
          <label>
            곡
            <select value={songId} onChange={(event) => setSongId(event.target.value)}>
              {ready.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            소절
            <select value={phrase} onChange={(event) => setPhrase(event.target.value)}>
              <option value="">곡 전체</option>
              {song?.phrases.map((item, index) => (
                <option key={item.id} value={index}>
                  {index + 1}. {item.text}
                </option>
              ))}
            </select>
          </label>
          <label>
            내용
            <textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={300} rows={4} placeholder="이 곡 부를 때 도움이 된 요령" />
          </label>
          <div className="kq-row">
            <span className="kq-pill">{nickname}</span>
            <select value={region} onChange={(event) => setRegion(event.target.value)} aria-label="지역">
              <option value="">지역 비공개</option>
              {REGIONS.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </div>
          <button type="button" className="kq-btn kq-btn--primary" disabled={body.trim().length < 2} onClick={submit}>
            꿀팁 올리기
          </button>
          <p className="kq-muted kq-small">{body.length}/300 · 욕설·광고는 카운터에서 숨겨요</p>
        </aside>
      </div>
    </div>
  )
}

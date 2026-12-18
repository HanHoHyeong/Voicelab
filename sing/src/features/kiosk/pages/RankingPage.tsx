import { useEffect, useMemo, useState } from 'react'
import { SONGS } from '../../../data/songs'
import { api, type HallRow, type RegionRow } from '../api'
import { kSongOf } from '../catalog'
import { useKiosk } from '../context'
import { CoverArt } from '../CoverArt'
import { useScores } from '../hooks'
import { RankList } from '../parts'
import { Empty, PageHead, Tabs } from '../ui'

type Board = 'hall' | 'regions' | 'songs'

export function RankingPage() {
  const [board, setBoard] = useState<Board>('hall')
  return (
    <div className="kq-page">
      <PageHead title="랭킹" sub="전국 노래방 점수가 모여요">
        <Tabs<Board>
          value={board}
          options={[
            { id: 'hall', label: '명예의 전당' },
            { id: 'regions', label: '지역 대항전' },
            { id: 'songs', label: '곡별 순위' },
          ]}
          onChange={setBoard}
        />
      </PageHead>
      {board === 'hall' && <Hall />}
      {board === 'regions' && <Regions />}
      {board === 'songs' && <SongBoards />}
    </div>
  )
}

function Hall() {
  const [rows, setRows] = useState<HallRow[] | null>(null)
  useEffect(() => {
    api.hallOfFame(30).then(setRows).catch(() => setRows([]))
  }, [])
  if (rows === null) return <p className="kq-muted">불러오는 중…</p>
  if (rows.length === 0) return <Empty title="아직 점수가 없어요">첫 기록을 세워 보세요.</Empty>
  return (
    <ol className="kq-hall">
      {rows.map((row, index) => {
        const song = kSongOf(row.songId)
        return (
          <li key={`${row.at}-${index}`} data-top={index < 3 || undefined}>
            <span className="kq-hall__rank">{index + 1}</span>
            <span className="kq-hall__name">
              <b>{row.nickname}</b>
              <small>{row.region ?? '지역 비공개'}</small>
            </span>
            <span className="kq-hall__song">
              {song && <CoverArt song={song} showText={false} className="kq-hall__art" />}
              {song?.title ?? row.songId}
            </span>
            <span className="kq-hall__score">{row.score}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Regions() {
  const [rows, setRows] = useState<RegionRow[] | null>(null)
  useEffect(() => {
    api.regionStats().then(setRows).catch(() => setRows([]))
  }, [])
  if (rows === null) return <p className="kq-muted">불러오는 중…</p>
  if (rows.length === 0) return <Empty title="지역을 밝힌 점수가 아직 없어요">점수에 지역을 남기면 지역 대항전에 들어가요.</Empty>
  return (
    <section className="kq-glass">
      <h2 className="kq-h">지역별 평균 점수</h2>
      <ol className="kq-regionbars">
        {rows.map((row, index) => (
          <li key={row.region}>
            <span className="kq-regionbars__rank">{index + 1}</span>
            <span className="kq-regionbars__name">{row.region}</span>
            <span className="kq-regionbars__track">
              <span className="kq-regionbars__bar" style={{ width: `${Math.max(2, row.average)}%` }} />
            </span>
            <span className="kq-regionbars__value">{row.average}점</span>
            <span className="kq-muted kq-small">
              {row.plays}회 · 최고 {row.best}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function SongBoards() {
  const { openSong } = useKiosk()
  const ready = useMemo(() => SONGS.map((song) => kSongOf(song.id)).filter((song) => song !== undefined), [])
  const [pick, setPick] = useState(ready[0]?.songId ?? null)
  const board = useScores(pick)
  const song = pick ? kSongOf(pick) : undefined
  return (
    <div className="kq-songboards">
      <ul className="kq-songboards__list">
        {ready.map((item) => (
          <li key={item.key}>
            <button type="button" aria-pressed={item.songId === pick} onClick={() => setPick(item.songId)}>
              <CoverArt song={item} showText={false} className="kq-songboards__art" />
              <span>
                <b>{item.title}</b>
                <small>{item.artist}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <section className="kq-glass">
        {song && (
          <header className="kq-songboards__head">
            <h2>{song.title}</h2>
            <button type="button" className="kq-btn kq-btn--small" onClick={() => openSong(song)}>
              곡 정보
            </button>
          </header>
        )}
        <RankList board={board} />
        {board && board.total > 0 && <p className="kq-muted kq-small">전체 {board.total}명 · 평균 {board.average}점</p>}
      </section>
    </div>
  )
}

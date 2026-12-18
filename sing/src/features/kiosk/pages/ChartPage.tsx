import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { CHART_SOURCE, kSongOf, type KSong } from '../catalog'
import { useKiosk } from '../context'
import { CoverArt } from '../CoverArt'
import { usePaged } from '../hooks'
import { Empty, HeartButton, PageHead, Pager, SongRow, Tabs } from '../ui'

const PAGE = 20

type Board = 'chart' | 'store'

export function ChartPage() {
  const { songs } = useKiosk()
  const [board, setBoard] = useState<Board>('chart')
  const [played, setPlayed] = useState<{ songId: string; plays: number }[]>([])
  useEffect(() => {
    api.chart(50).then(setPlayed).catch(() => setPlayed([]))
  }, [])

  const chart = useMemo(() => songs.filter((song) => song.rank !== null), [songs])
  const store = useMemo(
    () =>
      played.flatMap((row, index): KSong[] => {
        const song = kSongOf(row.songId)
        return song ? [{ ...song, rank: index + 1 }] : []
      }),
    [played],
  )
  const list = board === 'chart' ? chart : store
  const podium = list.slice(0, 3)
  const rest = list.slice(3)
  const paged = usePaged(rest, PAGE)

  return (
    <div className="kq-page">
      <PageHead title="인기차트" sub={board === 'chart' && CHART_SOURCE ? `${CHART_SOURCE.source} · ${CHART_SOURCE.fetchedAt} 기준` : '이 매장에서 끝까지 부른 횟수'}>
        <Tabs<Board>
          value={board}
          options={[
            { id: 'chart', label: '가요 TOP100' },
            { id: 'store', label: '이 매장 인기' },
          ]}
          onChange={(id) => {
            setBoard(id)
            paged.setPage(0)
          }}
        />
      </PageHead>

      {list.length === 0 ? (
        <Empty title={board === 'chart' ? '차트 자료가 없어요' : '아직 이 매장에서 부른 곡이 없어요'}>
          <p className="kq-muted">{board === 'chart' ? 'src/data/local/_chart.json을 넣으면 보여요.' : '노래를 끝까지 부르면 여기 쌓여요.'}</p>
        </Empty>
      ) : (
        <>
          <section className="kq-podium" aria-label="1~3위">
            {podium.map((song) => (
              <Podium key={song.key} song={song} />
            ))}
          </section>
          {rest.length > 0 && (
            <>
              <div className="kq-listhead">
                <span>순위</span>
                <span />
                <span>번호</span>
                <span>곡 제목 · 가수</span>
                <Pager page={paged.page} pages={paged.pages} size={PAGE} total={rest.length} onPage={paged.setPage} />
              </div>
              <ol className="kq-songlist">
                {paged.rows.map((song) => (
                  <SongRow key={song.key} song={song} />
                ))}
              </ol>
              <div className="kq-pager-bottom">
                <Pager page={paged.page} pages={paged.pages} size={PAGE} total={rest.length} onPage={paged.setPage} />
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

function Podium({ song }: { song: KSong }) {
  const { play, reserve, openSong } = useKiosk()
  return (
    <article className="kq-podium__card" data-rank={song.rank}>
      <span className="kq-podium__medal">{song.rank}</span>
      <button type="button" className="kq-podium__art" onClick={() => openSong(song)} aria-label={`${song.title} 곡 정보`}>
        <CoverArt song={song} />
      </button>
      <div className="kq-podium__body">
        <p className="kq-podium__num">{song.number}</p>
        <h3>{song.title}</h3>
        <p className="kq-muted">{song.artist}</p>
        <div className="kq-row">
          <button type="button" className="kq-play" onClick={() => play(song)}>
            ▶ 부르기
          </button>
          <button type="button" className="kq-mini" onClick={() => reserve(song)}>
            예약
          </button>
          <HeartButton song={song} />
        </div>
      </div>
    </article>
  )
}

import { useMemo } from 'react'
import { artistGroups } from '../catalog'
import { useKiosk } from '../context'
import { ArtistBadge, CoverArt } from '../CoverArt'
import { PageHead, SongRow } from '../ui'

export function ArtistsPage() {
  const { songs, nav, go } = useKiosk()
  const groups = useMemo(() => artistGroups(songs), [songs])
  const picked = nav.artist ? groups.find((group) => group.name === nav.artist) : undefined

  if (picked) {
    return (
      <div className="kq-page">
        <PageHead title={picked.name} sub={`인기차트 안의 곡 ${picked.songs.length}개`}>
          <button type="button" className="kq-btn" onClick={() => go('artists')}>
            ← 가수 목록
          </button>
        </PageHead>
        <div className="kq-artisthero">
          <ArtistBadge name={picked.name} className="kq-artistbadge--big" />
          <div className="kq-artisthero__covers">
            {picked.songs.slice(0, 5).map((song) => (
              <CoverArt key={song.key} song={song} showText={false} />
            ))}
          </div>
        </div>
        <ol className="kq-songlist">
          {picked.songs.map((song) => (
            <SongRow key={song.key} song={song} />
          ))}
        </ol>
      </div>
    )
  }

  return (
    <div className="kq-page">
      <PageHead title="가수별" sub="인기차트에 곡이 많은 가수부터" />
      <div className="kq-artists">
        {groups.map((group) => (
          <button key={group.name} type="button" className="kq-artist" onClick={() => go({ page: 'artists', artist: group.name })}>
            <ArtistBadge name={group.name} />
            <b>{group.name}</b>
            <small>
              {group.songs.length}곡 · 최고 {group.songs[0].rank ? `${Math.min(...group.songs.map((song) => song.rank ?? 999))}위` : '–'}
            </small>
            {group.songs.some((song) => song.songId) && <span className="kq-tag kq-tag--ready">코칭곡</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

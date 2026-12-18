import { useMemo } from 'react'
import { songByNumber, type KSong } from '../catalog'
import { useKiosk } from '../context'
import { Empty, PageHead, SongRow } from '../ui'

export function FavoritesPage() {
  const { member, favorites, songs, requireLogin, go } = useKiosk()
  const list = useMemo(
    () => [...favorites].map((number) => songByNumber(number, songs)).filter((song): song is KSong => song !== undefined),
    [favorites, songs],
  )

  if (!member) {
    return (
      <div className="kq-page">
        <PageHead title="애창곡" sub="자주 부르는 곡을 담아 두고 한 번에 예약해요" />
        <Empty title="로그인하면 애창곡을 쓸 수 있어요">
          <p className="kq-muted">닉네임과 숫자 4자리 PIN이면 돼요. 처음이면 바로 만들어져요.</p>
          <button type="button" className="kq-btn kq-btn--primary kq-btn--big" onClick={() => requireLogin()}>
            로그인 / 회원 만들기
          </button>
        </Empty>
      </div>
    )
  }

  return (
    <div className="kq-page">
      <PageHead title="애창곡" sub={`${member.profile.nickname} 님이 담은 곡 ${list.length}개`} />
      {list.length === 0 ? (
        <Empty title="아직 담은 곡이 없어요">
          <p className="kq-muted">곡 목록의 ♡를 누르면 여기 담겨요.</p>
          <button type="button" className="kq-btn kq-btn--primary" onClick={() => go('chart')}>
            인기차트에서 고르기
          </button>
        </Empty>
      ) : (
        <ol className="kq-songlist">
          {list.map((song) => (
            <SongRow key={song.key} song={song} />
          ))}
        </ol>
      )}
    </div>
  )
}

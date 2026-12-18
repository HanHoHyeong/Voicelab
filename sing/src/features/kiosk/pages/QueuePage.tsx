import { kSongOf } from '../catalog'
import { useKiosk } from '../context'
import { CoverArt } from '../CoverArt'
import { remainingText } from '../hooks'
import { KeyBadge } from '../parts'
import { Empty, PageHead } from '../ui'

export function QueuePage() {
  const { room, startQueue, cancel, prioritize, go } = useKiosk()
  const playing = room.nowPlaying ? kSongOf(room.nowPlaying.songId) : undefined
  return (
    <div className="kq-page">
      <PageHead title="예약 목록" sub={`예약 ${room.queue.length}곡 · 남은 ${remainingText(room)}`}>
        {room.queue.length > 0 && !room.nowPlaying && (
          <button type="button" className="kq-btn kq-btn--primary kq-btn--big" onClick={startQueue}>
            ▶ 예약곡 시작
          </button>
        )}
      </PageHead>
      {playing && (
        <section className="kq-nowbar">
          <span className="kq-nowbar__tag">부르는 중</span>
          <CoverArt song={playing} showText={false} className="kq-nowbar__art" />
          <b>{playing.title}</b>
          <span className="kq-muted">{playing.artist}</span>
        </section>
      )}
      {room.queue.length === 0 ? (
        <Empty title="예약한 곡이 없어요">
          <p className="kq-muted">곡 목록에서 예약을 누르거나 폰 리모컨으로 예약하세요.</p>
          <button type="button" className="kq-btn kq-btn--primary" onClick={() => go('chart')}>
            인기차트 보기
          </button>
        </Empty>
      ) : (
        <ol className="kq-queuebig">
          {room.queue.map((entry, index) => {
            const song = kSongOf(entry.songId)
            return (
              <li key={entry.id} data-first={index === 0 || undefined}>
                <span className="kq-queuebig__no">{String(index + 1).padStart(2, '0')}</span>
                {song && <CoverArt song={song} showText={false} className="kq-queuebig__art" />}
                <span className="kq-queuebig__num">{song?.number ?? '-'}</span>
                <span className="kq-queuebig__title">
                  <b>{song?.title ?? entry.songId}</b>
                  <small>
                    {song?.artist} <KeyBadge transpose={entry.transpose} rate={entry.rate} />
                  </small>
                </span>
                <span className="kq-row">
                  {index === 0 ? (
                    <button type="button" className="kq-play" onClick={startQueue} disabled={Boolean(room.nowPlaying)}>
                      ▶ 시작
                    </button>
                  ) : (
                    <button type="button" className="kq-mini" onClick={() => prioritize(entry)}>
                      맨 앞으로
                    </button>
                  )}
                  <button type="button" className="kq-mini kq-mini--warn" onClick={() => cancel(entry)}>
                    취소
                  </button>
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

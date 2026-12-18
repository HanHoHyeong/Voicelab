import type { RoomState } from '../api'

export function Expired({ room, onAdd }: { room: RoomState; onAdd: (body: { songs?: number; seconds?: number }) => void }) {
  return (
    <div className="kq-modal" role="dialog" aria-modal="true" aria-label="이용 끝">
      <div className="kq-modal__body kq-center">
        <h2>{room.mode === 'songs' ? '남은 곡을 다 불렀어요' : '이용 시간이 끝났어요'}</h2>
        <p className="kq-muted">예약은 그대로 남아 있어요. 카운터에서 추가하거나 아래에서 서비스를 넣을 수 있어요.</p>
        <div className="kq-row">
          {room.mode === 'songs' ? (
            <>
              <button type="button" className="kq-btn kq-btn--primary" onClick={() => onAdd({ songs: 1 })}>
                1곡 추가
              </button>
              <button type="button" className="kq-btn" onClick={() => onAdd({ songs: 3 })}>
                3곡 추가
              </button>
            </>
          ) : (
            <button type="button" className="kq-btn kq-btn--primary" onClick={() => onAdd({ seconds: 600 })}>
              10분 추가
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

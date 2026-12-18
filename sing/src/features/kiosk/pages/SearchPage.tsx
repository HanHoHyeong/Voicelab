import { useMemo, useState } from 'react'
import { searchKSongs, type SearchField } from '../catalog'
import { useKiosk } from '../context'
import { usePaged } from '../hooks'
import { Keypad } from '../parts'
import { Empty, PageHead, Pager, SongRow, Tabs } from '../ui'

const PAGE = 20
const FIELDS: { id: SearchField; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'title', label: '제목' },
  { id: 'artist', label: '가수' },
  { id: 'number', label: '번호' },
]
const HINTS = ['ㅎㅂㅎㅈ', '엠씨더맥스', '버즈', '성시경', '14260']

export function SearchPage() {
  const { songs, nav } = useKiosk()
  const [query, setQuery] = useState(nav.query ?? '')
  const [field, setField] = useState<SearchField>('all')
  const results = useMemo(() => (query.trim() ? searchKSongs(songs, query, field) : []), [songs, query, field])
  const paged = usePaged(results, PAGE)

  return (
    <div className="kq-page">
      <PageHead title="곡 검색" sub="제목, 가수, 초성(ㅎㅂㅎㅈ), 곡 번호로 찾아요">
        <Tabs<SearchField>
          value={field}
          options={FIELDS}
          onChange={(id) => {
            setField(id)
            paged.setPage(0)
          }}
        />
      </PageHead>
      <div className="kq-searchbar">
        <input
          type="search"
          value={query}
          autoFocus
          inputMode={field === 'number' ? 'numeric' : 'text'}
          onChange={(event) => {
            setQuery(event.target.value)
            paged.setPage(0)
          }}
          placeholder={field === 'number' ? '곡 번호' : '찾을 말을 넣으세요'}
          aria-label="검색어"
        />
        {query && (
          <button type="button" className="kq-btn" onClick={() => setQuery('')}>
            지우기
          </button>
        )}
      </div>

      {query.trim() === '' ? (
        <div className="kq-searchidle">
          <div>
            <h2 className="kq-h">이렇게 찾아 보세요</h2>
            <div className="kq-row">
              {HINTS.map((hint) => (
                <button key={hint} type="button" className="kq-chipbtn" onClick={() => setQuery(hint)}>
                  {hint}
                </button>
              ))}
            </div>
          </div>
          <div className="kq-searchidle__pad">
            <h2 className="kq-h">번호로 찾기</h2>
            <Keypad
              onDigit={(d) => {
                setField('number')
                setQuery((current) => (/^\d{0,4}$/.test(current) ? current + d : d))
              }}
              onBack={() => setQuery((current) => current.slice(0, -1))}
              onEnter={() => {}}
              enterLabel="찾기"
            />
          </div>
        </div>
      ) : results.length === 0 ? (
        <Empty title="찾는 곡이 없어요">
          <p className="kq-muted">띄어쓰기를 빼거나 초성으로 찾아 보세요.</p>
        </Empty>
      ) : (
        <>
          <div className="kq-listhead">
            <span>순위</span>
            <span />
            <span>번호</span>
            <span>검색 결과 {results.length}곡</span>
            <Pager page={paged.page} pages={paged.pages} size={PAGE} total={results.length} onPage={paged.setPage} />
          </div>
          <ol className="kq-songlist">
            {paged.rows.map((song) => (
              <SongRow key={song.key} song={song} />
            ))}
          </ol>
        </>
      )}
    </div>
  )
}

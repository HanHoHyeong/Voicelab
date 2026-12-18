import { useState } from 'react'
import { useKiosk } from '../context'
import { LESSONS, type LessonKind } from '../lessons'
import { PageHead, Tabs } from '../ui'

type Filter = 'all' | LessonKind

const KINDS: { id: Filter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: '발성', label: '발성' },
  { id: '호흡', label: '호흡' },
  { id: '표현', label: '표현' },
  { id: '음정', label: '음정' },
  { id: '기본기', label: '기본기' },
]

const TONES: Record<LessonKind, string> = { 발성: 'violet', 호흡: 'blue', 표현: 'pink', 음정: 'cyan', 기본기: 'green' }

export function LessonsPage() {
  const { openLesson } = useKiosk()
  const [filter, setFilter] = useState<Filter>('all')
  const list = LESSONS.filter((lesson) => filter === 'all' || lesson.kind === filter)
  return (
    <div className="kq-page">
      <PageHead title="보컬 강의" sub="곡에 나오는 기술마다 짧은 강의와 따라 하기 단계">
        <Tabs<Filter> value={filter} options={KINDS} onChange={setFilter} />
      </PageHead>
      <div className="kq-lessongrid">
        {list.map((lesson) => (
          <button key={lesson.id} type="button" className="kq-lessoncard" data-tone={TONES[lesson.kind]} onClick={() => openLesson(lesson.id)}>
            <span className="kq-lessoncard__thumb" aria-hidden="true">
              <span className="kq-lessoncard__play">▶</span>
              <span className="kq-lessoncard__kind">{lesson.kind}</span>
            </span>
            <b>{lesson.title}</b>
            <span className="kq-lessoncard__sum">{lesson.summary}</span>
            <span className="kq-lessoncard__state">{lesson.videoUrl ? '영상 보기' : `따라 하기 ${lesson.steps.length}단계 · 영상 준비 중`}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

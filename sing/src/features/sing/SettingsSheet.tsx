import { KeyStepper, Segmented, Toggle } from './Controls'
import type { HudState, SingSession } from './session'
import { Sheet } from './Sheet'
import { RATE_OPTIONS, VIEW_MODES, formatRate, type ViewMode } from './viewModes'

interface SettingsSheetProps {
  session: SingSession
  hud: HudState
  mode: ViewMode
  onMode: (mode: ViewMode) => void
  hints: boolean
  onHints: (on: boolean) => void
  syllables: boolean
  onSyllables: (on: boolean) => void
  cameraOn: boolean
  onCamera: (on: boolean) => void
  onClose: () => void
}

/** 노래 화면의 설정 창: 보기, 힌트, 막대 아래 가사, 키, 속도, 옥타브 무시, 카메라 */
export function SettingsSheet({
  session,
  hud,
  mode,
  onMode,
  hints,
  onHints,
  syllables,
  onSyllables,
  cameraOn,
  onCamera,
  onClose,
}: SettingsSheetProps) {
  return (
    <Sheet title="설정" onClose={onClose}>
      <div className="sing-sheet__body sing-lines">
        <Segmented
          label="보기"
          showLabel
          value={mode}
          onChange={onMode}
          options={VIEW_MODES.map((view) => ({ value: view.id, label: view.label }))}
        />
        <Toggle pressed={hints} onChange={onHints}>
          힌트
        </Toggle>
        <Toggle pressed={syllables} onChange={onSyllables}>
          막대 아래 가사
        </Toggle>
        <KeyStepper value={hud.transpose} onChange={(value) => session.setTranspose(value)} showLabel />
        <Segmented
          label="속도"
          showLabel
          value={hud.rate}
          onChange={(rate) => session.setRate(rate)}
          options={RATE_OPTIONS.map((value) => ({ value, label: formatRate(value) }))}
        />
        <Toggle
          pressed={hud.ignoreOctave}
          onChange={(ignore) => session.setIgnoreOctave(ignore)}
          title="한 옥타브 낮추거나 높여 불러도 맞은 것으로 봅니다"
        >
          옥타브 무시
        </Toggle>
        <Toggle pressed={cameraOn} onChange={onCamera}>
          카메라
        </Toggle>
      </div>
    </Sheet>
  )
}

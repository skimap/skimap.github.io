// The tool rail: one button per tool, the active one blue. The tool decides what the map click and the
// options strip under the action bar do.
import {useLang, type StringKey} from '../i18n'
import type {Draft} from './trackTools'
import {KEY_CHIP, type Action} from './shortcuts'

export type Tool = 'select' | 'trim' | 'cut' | 'section'
export const TOOLS: Tool[] = ['select', 'trim', 'cut', 'section']
const TOOL_TEXT = {
  select: 'studio.tool.select', trim: 'studio.tool.trim', cut: 'studio.tool.cut', section: 'studio.tool.section',
} as const satisfies Record<Tool, StringKey>

export const toolOf = (a: Action): Tool | null => a.startsWith('tool:') ? a.slice(5) as Tool : null

interface Props {
  tool: Tool
  onTool: (tool: Tool) => void
}

export function ToolRail({tool, onTool}: Props) {
  const {t} = useLang()
  return (
    <nav aria-label={t('studio.tools')} className="flex flex-row gap-1 border-separator bg-surface-2 p-1 md:flex-col md:border-r">
      {TOOLS.map(id => {
        const on = id === tool
        const chip = KEY_CHIP[`tool:${id}` as Action]
        return (
          <button key={id} type="button" aria-pressed={on} onClick={() => onTool(id)}
            className={`flex h-12 w-12 flex-col items-center justify-center rounded-btn border-0 text-[11px] leading-tight ${on ? 'bg-[#1d73d8] text-white' : 'bg-transparent text-ink'}`}>
            <span className="text-body font-semibold">{chip}</span>
            <span>{t(TOOL_TEXT[id])}</span>
          </button>
        )
      })}
    </nav>
  )
}

interface OptionsProps {
  tool: Tool
  /** the open file's points can be edited; false when none is open */
  editable: boolean
  draft: Draft | null
  hasEdits: boolean
  busy: boolean
  /** a line to show at the right: what the last batch did, or what went wrong */
  notice: string | null
  /** the notice is about a change that can be taken back */
  onUndo?: () => void
  problem: string | null
  onSaveTrim: () => void
  onCut: () => void
  onClearEdits: () => void
  /** put the handles back where the saved edits have them */
  onCancel: () => void
}

const SMALL = 'shrink-0 min-h-[28px] rounded-btn border-0 px-3 text-subhead font-semibold disabled:opacity-40'

/** The strip under the action bar: what the current tool does, and the buttons that apply it. */
export function ToolOptions(p: OptionsProps) {
  const {t} = useLang()
  const usable = p.editable && p.draft !== null && (p.tool === 'trim' || p.tool === 'cut')
  const hint = p.tool === 'select' ? 'studio.hint.select' : p.tool === 'section' ? 'studio.hint.section'
    : !p.editable ? 'studio.hint.nothing' : p.tool === 'trim' ? 'studio.hint.trim' : 'studio.hint.cut'
  return (
    <div className="flex min-h-[36px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-separator bg-surface px-3 py-1 text-subhead text-ink-2">
      <span>{t(hint)}</span>
      {usable && p.tool === 'trim' && (
        <>
          <button type="button" disabled={p.busy} onClick={p.onSaveTrim} className={`${SMALL} bg-surface-2 text-accent-text`}>{t('studio.saveTrim')}</button>
          {p.hasEdits && <button type="button" disabled={p.busy} onClick={p.onClearEdits} className={`${SMALL} bg-transparent text-accent-text`}>{t('studio.clearEdits')}</button>}
        </>
      )}
      {usable && p.tool === 'cut' && p.draft && (
        <>
          <button type="button" disabled={p.busy || p.draft.cutFrom === p.draft.cutTo} onClick={p.onCut}
            className={`${SMALL} bg-surface-2 text-danger`}>{t('studio.cutApply')}</button>
          <button type="button" disabled={p.busy} onClick={p.onCancel} className={`${SMALL} bg-transparent text-danger`}>{t('studio.cancel')}</button>
        </>
      )}
      {p.problem
        ? <span role="alert" className="ml-auto font-semibold text-danger">{p.problem}</span>
        : p.notice && (
          <span role="status" className="ml-auto flex items-center gap-2 font-semibold text-ink">
            {p.notice}
            {p.onUndo && <><span aria-hidden="true">·</span><button type="button" disabled={p.busy} onClick={p.onUndo} className={`${SMALL} bg-transparent text-accent-text`}>{t('studio.act.undo')}</button></>}
          </span>
        )}
    </div>
  )
}

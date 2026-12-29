// The lists of the history and the bin: a heading for a group, a line with what it is about and its button, and the end of the list.
import type {ReactNode} from 'react'

export const GroupTitle = ({text}: {text: string}) => (
  <h3 className="m-0 flex min-h-[44px] items-center border-0 border-t border-solid border-separator bg-surface-2 px-4 text-subhead font-semibold text-ink md:min-h-[40px]">{text}</h3>
)

interface LineProps {
  title: string
  /** what it is about, in parts: a line breaks between two of them */
  about: (string | false | null)[]
  /** why its button did not work */
  problem?: string | null
  children?: ReactNode
}
export const ListLine = ({title, about, problem, children}: LineProps) => (
  <li className="flex min-h-[60px] items-center gap-2 border-0 border-t border-solid border-separator py-2 pl-4 pr-0.5 md:min-h-[54px]">
    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <span className="block text-callout font-semibold text-ink">{title}</span>
      <span className="block text-footnote tabular-nums text-ink-2">{about.filter(Boolean).map(x => (x as string).replace(/ /g, '\u00a0')).join(' · ')}</span>
      {problem && <span role="alert" className="block text-footnote font-semibold text-danger">{problem}</span>}
    </div>
    {children}
  </li>
)

/** What follows the last line: an error of the whole list, and a button. */
export const ListEnd = ({problem, children}: {problem: string | null; children?: ReactNode}) => (
  <div className="flex flex-col items-start gap-3 border-0 border-t border-solid border-separator p-4">
    {problem && <p role="alert" className="m-0 text-callout text-danger">{problem}</p>}
    {children}
  </div>
)

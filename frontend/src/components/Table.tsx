import { useId, useState, type MouseEvent, type ReactNode } from 'react'
import { cx } from '../design-system/cx.ts'
import { Button } from './Button.tsx'

const PAGE_SIZE = 10

type TableColumnBase = {
  header: string
  /** Keeps `header` for screen readers but hides it visually, e.g. for an actions column. */
  srOnly?: boolean
  /** Let cell content wrap instead of staying on one line. */
  wrap?: boolean
}

/**
 * A column keyed by a field of the row may omit `render` and shows that field
 * as text. Any other key (a computed or actions column) must supply `render`.
 */
export type TableColumn<T> = TableColumnBase &
  (
    | { key: Extract<keyof T, string>; render?: (row: T) => ReactNode }
    | { key: string; render: (row: T) => ReactNode }
  )

export type TableProps<T> = {
  columns: ReadonlyArray<TableColumn<T>>
  rows: ReadonlyArray<T>
  getRowKey: (row: T) => string
  emptyMessage?: string
  /**
   * Makes rows expandable: clicking a row (or its chevron button) shows this
   * below it. Clicks on the row's own buttons, links and fields don't toggle.
   */
  renderExpanded?: (row: T) => ReactNode
  /** Names a row for its expand button's accessible label, e.g. a device MAC. */
  getRowLabel?: (row: T) => string
}

/** Clicks landing on (or inside) one of these belong to that control, not the row. */
const INTERACTIVE = 'button, a, input, select, textarea, label, [role="button"]'

function cellContent<T>(column: TableColumn<T>, row: T): ReactNode {
  if (column.render) return column.render(row)
  return String(row[column.key as keyof T] ?? '')
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={cx('size-[16px] shrink-0 transition-transform', open && 'rotate-90')}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  )
}

export function Table<T>({
  columns,
  rows,
  getRowKey,
  emptyMessage = 'No records found.',
  renderExpanded,
  getRowLabel,
}: TableProps<T>) {
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const idPrefix = useId()
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  // Clamped rather than stored -- if `rows` shrinks (a reload, a filter) while
  // sitting on a now out-of-range page, this snaps back to the last valid one
  // on its own instead of rendering an empty page with no way back.
  const currentPage = Math.min(page, totalPages)
  const pageRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const columnCount = columns.length + (renderExpanded ? 1 : 0)
  // Both layouts are in the DOM (one hidden by CSS), so each gets its own id.
  const detailsId = (key: string, layout: 'card' | 'table') => `${idPrefix}-${layout}-${key}-details`

  function toggle(key: string) {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleFromRow(event: MouseEvent<HTMLElement>, key: string) {
    if (!renderExpanded) return
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return
    toggle(key)
  }

  function expandButton(row: T, key: string, layout: 'card' | 'table', visibleLabel?: string) {
    const open = expanded.has(key)
    const name = getRowLabel ? ` for ${getRowLabel(row)}` : ''
    return (
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId(key, layout)}
        aria-label={`${open ? 'Hide' : 'Show'} details${name}`}
        onClick={() => toggle(key)}
        className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent p-1 font-sans text-sm text-text hover:text-text-heading"
      >
        <Chevron open={open} />
        {visibleLabel}
      </button>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg border border-border font-sans shadow-sm">
      {/* Phone widths: a real <table> forces either tiny unreadable text or a
          horizontal scroll that clips the first column out of view with no
          obvious affordance to scroll back -- a stacked label/value card per
          row keeps every column on screen with no scrolling at all. */}
      <div className="divide-y divide-border bg-code-bg sm:hidden">
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-text">{emptyMessage}</div>
        ) : (
          pageRows.map((row) => {
            const key = getRowKey(row)
            return (
              <div key={key} className="flex flex-col gap-2 px-4 py-3">
                {columns.map((column) =>
                  column.srOnly ? (
                    <div key={column.key} className="mt-1 border-t border-border pt-2 text-sm text-text-heading">
                      {cellContent(column, row)}
                    </div>
                  ) : (
                    <div key={column.key} className="flex items-start justify-between gap-3">
                      <span className="shrink-0 text-xs font-medium tracking-wide text-text uppercase">{column.header}</span>
                      <span className="text-right text-sm text-text-heading">{cellContent(column, row)}</span>
                    </div>
                  ),
                )}
                {renderExpanded && (
                  <>
                    <div className="border-t border-border pt-2">{expandButton(row, key, 'card', 'Details')}</div>
                    {expanded.has(key) && <div id={detailsId(key, 'card')}>{renderExpanded(row)}</div>}
                  </>
                )}
              </div>
            )
          })
        )}
      </div>

      <div className="@container hidden overflow-x-auto sm:block">
        <table className="min-w-full divide-y divide-border text-left">
          <thead className="bg-bg">
            <tr>
              {renderExpanded && (
                <th scope="col" className="w-[1%] bg-bg py-3 pr-0 pl-4">
                  <span className="sr-only">Details</span>
                </th>
              )}
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className="bg-bg px-6 py-3 text-sm font-medium tracking-wider whitespace-nowrap text-text uppercase"
                >
                  {column.srOnly ? <span className="sr-only">{column.header}</span> : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-code-bg">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="px-6 py-8 text-center text-sm text-text">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pageRows.flatMap((row) => {
                const key = getRowKey(row)
                const open = renderExpanded !== undefined && expanded.has(key)
                const cells = (
                  <tr
                    key={key}
                    onClick={(event) => toggleFromRow(event, key)}
                    className={cx(
                      'group transition-colors hover:bg-bg',
                      renderExpanded && 'cursor-pointer',
                      open && 'bg-bg',
                    )}
                  >
                    {renderExpanded && <td className="w-[1%] py-4 pr-0 pl-4">{expandButton(row, key, 'table')}</td>}
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cx('px-6 py-4 text-sm text-text-heading', column.wrap ? 'whitespace-normal' : 'whitespace-nowrap')}
                      >
                        {cellContent(column, row)}
                      </td>
                    ))}
                  </tr>
                )
                if (!open || !renderExpanded) return [cells]
                return [
                  cells,
                  <tr key={`${key}-details`} id={detailsId(key, 'table')} className="bg-bg">
                    <td colSpan={columnCount} className="p-0">
                      {/* A wide table scrolls sideways; keep the details pinned to
                          the visible part (100cqw = the scroll area's width). */}
                      <div className="sticky left-0 w-[100cqw] px-6 pt-2 pb-6">{renderExpanded(row)}</div>
                    </td>
                  </tr>,
                ]
              })
            )}
          </tbody>
        </table>
      </div>

      {rows.length > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-3 border-t border-border bg-bg px-4 py-3">
          <span className="text-sm text-text">
            Page {currentPage} of {totalPages}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={currentPage <= 1} onPress={() => setPage(currentPage - 1)}>
              Previous
            </Button>
            <Button variant="secondary" size="sm" disabled={currentPage >= totalPages} onPress={() => setPage(currentPage + 1)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

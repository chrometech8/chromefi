import type { ReactNode } from 'react'
import { cx } from '../design-system/cx.ts'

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
}

function cellContent<T>(column: TableColumn<T>, row: T): ReactNode {
  if (column.render) return column.render(row)
  return String(row[column.key as keyof T] ?? '')
}

export function Table<T>({ columns, rows, getRowKey, emptyMessage = 'No records found.' }: TableProps<T>) {
  return (
    <div className="overflow-hidden rounded-lg border border-border font-sans shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-border text-left">
          <thead className="bg-bg">
            <tr>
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
                <td colSpan={columns.length} className="px-6 py-8 text-center text-sm text-text">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={getRowKey(row)} className="group transition-colors hover:bg-bg">
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cx('px-6 py-4 text-sm text-text-heading', column.wrap ? 'whitespace-normal' : 'whitespace-nowrap')}
                    >
                      {cellContent(column, row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

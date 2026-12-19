import { Fragment, type ReactNode, useState } from 'react'
import { css } from '@/styled-system/css'
import { getVisibleRange } from '../utils/raisedHands'

/**
 * A list of fixed-height rows that renders only the rows on screen once it
 * holds more than `maxVisibleRows`: a large room can have hundreds of raised
 * hands. Its rows keep their own buttons, unlike a listbox's options. It sits
 * inside the section's list: the rows carry the listitem role. The rows
 * below the screen are rendered too (overscan): tabbing into their buttons
 * scrolls the list, which renders the next ones.
 */
export const VirtualRows = <T,>({
  items,
  rowHeight,
  maxVisibleRows,
  getKey,
  renderRow,
}: {
  items: T[]
  rowHeight: number
  maxVisibleRows: number
  getKey: (item: T) => string
  renderRow: (item: T) => ReactNode
}) => {
  const [scrollTop, setScrollTop] = useState(0)

  if (items.length <= maxVisibleRows) {
    return (
      <>
        {items.map((item) => (
          <Fragment key={getKey(item)}>{renderRow(item)}</Fragment>
        ))}
      </>
    )
  }

  const viewportHeight = maxVisibleRows * rowHeight
  const { first, last } = getVisibleRange(
    scrollTop,
    viewportHeight,
    rowHeight,
    items.length
  )
  return (
    <div
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      className={css({ overflowY: 'auto', position: 'relative' })}
      style={{ height: `${viewportHeight}px` }}
    >
      <div style={{ height: `${items.length * rowHeight}px` }}>
        {items.slice(first, last).map((item, offset) => (
          <div
            key={getKey(item)}
            className={css({
              position: 'absolute',
              left: 0,
              right: 0,
              display: 'flex',
              alignItems: 'center',
            })}
            style={{
              top: `${(first + offset) * rowHeight}px`,
              height: `${rowHeight}px`,
            }}
          >
            {renderRow(item)}
          </div>
        ))}
      </div>
    </div>
  )
}

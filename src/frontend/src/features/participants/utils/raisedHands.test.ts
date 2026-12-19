import type { Participant } from 'livekit-client'
import { describe, expect, it } from 'vitest'
import { getRaisedHandsQueue, getVisibleRange } from './raisedHands'

const person = (identity: string, handRaisedAt = '') =>
  ({ identity, attributes: { handRaisedAt } }) as unknown as Participant

const at = (ms: number) =>
  new Date(Date.UTC(2026, 11, 20, 1) + ms).toISOString()

describe('getRaisedHandsQueue', () => {
  it('orders 1 500 raised hands first come, first served', () => {
    // Raised one every 10 ms, listed in an unrelated order.
    const hands = Array.from({ length: 1500 }, (_, i) =>
      person(`viewer-${(i * 7919) % 1500}`, at(((i * 7919) % 1500) * 10))
    )
    const queue = getRaisedHandsQueue([person('host'), ...hands])

    expect(queue).toHaveLength(1500)
    expect(queue[0].identity).toBe('viewer-0')
    expect(queue[1499].identity).toBe('viewer-1499')
    for (let i = 1; i < queue.length; i++) {
      expect(Date.parse(queue[i].attributes.handRaisedAt)).toBeGreaterThan(
        Date.parse(queue[i - 1].attributes.handRaisedAt)
      )
    }
  })

  it('orders the same instant by identity, an invalid time last', () => {
    const queue = getRaisedHandsQueue([
      person('c', 'not a date'),
      person('b', at(0)),
      person('a', at(0)),
      person('lowered', ''),
    ])
    expect(queue.map((p) => p.identity)).toEqual(['a', 'b', 'c'])
  })
})

describe('getVisibleRange', () => {
  const ROW = 44
  const VIEWPORT = 8 * ROW

  it('renders a handful of the 1 500 rows at the top', () => {
    expect(getVisibleRange(0, VIEWPORT, ROW, 1500)).toEqual({
      first: 0,
      last: 12,
    })
  })

  it('renders the rows on screen, and a few on each side, once scrolled', () => {
    const { first, last } = getVisibleRange(700 * ROW + 10, VIEWPORT, ROW, 1500)
    expect(first).toBe(696)
    expect(last).toBe(713)
    expect(last - first).toBeLessThanOrEqual(8 + 1 + 2 * 4)
  })

  it('stops at the last row', () => {
    expect(getVisibleRange(1492 * ROW, VIEWPORT, ROW, 1500)).toEqual({
      first: 1488,
      last: 1500,
    })
    // Scrolled past the end (the list shrank): nothing out of range.
    const past = getVisibleRange(5000 * ROW, VIEWPORT, ROW, 1500)
    expect(past).toEqual({ first: 1500, last: 1500 })
  })
})

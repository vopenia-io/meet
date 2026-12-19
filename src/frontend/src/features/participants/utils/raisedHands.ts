import type { Participant } from 'livekit-client'

/** When the hand was raised, NaN when it is not or the value is invalid. */
export const getHandRaisedAt = (participant: Participant): number =>
  Date.parse(participant.attributes?.handRaisedAt ?? '')

/**
 * The raised hands in the order they were raised, first come first served;
 * the same instant is ordered by identity, as useRaisedHandPosition does,
 * and an invalid time goes last.
 */
export const getRaisedHandsQueue = (
  participants: Iterable<Participant>
): Participant[] =>
  [...participants]
    .filter((participant) => !!participant.attributes?.handRaisedAt)
    .map((participant) => {
      const at = getHandRaisedAt(participant)
      return { participant, at: Number.isNaN(at) ? Infinity : at }
    })
    .sort(
      (a, b) =>
        a.at - b.at ||
        a.participant.identity.localeCompare(b.participant.identity)
    )
    .map(({ participant }) => participant)

/**
 * The rows of a list of fixed-height rows to render for a scroll position:
 * the ones on screen, and `overscan` more on each side.
 */
export const getVisibleRange = (
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  count: number,
  overscan = 4
): { first: number; last: number } => {
  // Past the end when the list shrank under the scroll position.
  const first = Math.min(
    count,
    Math.max(0, Math.floor(scrollTop / rowHeight) - overscan)
  )
  const last = Math.min(
    count,
    Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan
  )
  return { first, last: Math.max(first, last) }
}

import { ParticipantKind, RoomEvent } from 'livekit-client'
import type { Participant, Room } from 'livekit-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUDIENCE_POLL_MS,
  type AudienceCount,
  countAudience,
  watchAudience,
} from './audience'

const person = (
  identity: string,
  { viewer = false, kind = ParticipantKind.STANDARD } = {}
) =>
  ({
    identity,
    kind,
    attributes: { viewer: viewer ? 'true' : 'false' },
  }) as unknown as Participant

// A room as the client sees it under Ilimo's announced roster: the server
// counts everyone, only the speakers (and the local viewer) are listed.
type Handler = (...args: unknown[]) => void
const fakeRoom = (local: Participant, remotes: Participant[], count = 0) => {
  const handlers = new Map<string, Set<Handler>>()
  const state = {
    localParticipant: local,
    remoteParticipants: new Map(remotes.map((p) => [p.identity, p])),
    numParticipants: count,
    on(event: string, handler: Handler) {
      const set = handlers.get(event) ?? new Set<Handler>()
      set.add(handler)
      handlers.set(event, set)
      return state
    },
    off(event: string, handler: Handler) {
      handlers.get(event)?.delete(handler)
      return state
    },
  }
  return {
    state,
    room: state as unknown as Room,
    emit: (event: string, ...args: unknown[]) =>
      handlers.get(event)?.forEach((handler) => handler(...args)),
    listeners: () =>
      [...handlers.values()].reduce((sum, set) => sum + set.size, 0),
  }
}

describe('countAudience', () => {
  it('counts the viewers the server does not list', () => {
    const speakers = [person('host'), person('a'), person('b')]
    expect(countAudience(speakers, 1500)).toEqual({
      total: 1500,
      speakers: 3,
      viewers: 1497,
    })
  })

  it('counts a listed viewer once, the local one included', () => {
    const listed = [person('me', { viewer: true }), person('host')]
    expect(countAudience(listed, 700)).toEqual({
      total: 700,
      speakers: 1,
      viewers: 699,
    })
  })

  it('never shows fewer people than are listed', () => {
    // Before the first RoomUpdate the count is 0; after it, it lags arrivals.
    const listed = [person('host'), person('a'), person('v', { viewer: true })]
    expect(countAudience(listed, 0)).toEqual({
      total: 3,
      speakers: 2,
      viewers: 1,
    })
    expect(countAudience(listed, 2).total).toBe(3)
  })

  it('leaves out egress and agents, as the server does', () => {
    const listed = [
      person('host'),
      person('recorder', { kind: ParticipantKind.EGRESS }),
      person('transcriber', { kind: ParticipantKind.AGENT }),
    ]
    expect(countAudience(listed, 10)).toEqual({
      total: 10,
      speakers: 1,
      viewers: 9,
    })
  })
})

describe('watchAudience', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('reads the server count again when it changes without an event', () => {
    const { state, room } = fakeRoom(person('host'), [person('a')], 2)
    const seen: AudienceCount[] = []
    const stop = watchAudience(room, (count) => seen.push(count))
    expect(seen).toEqual([{ total: 2, speakers: 2, viewers: 0 }])

    // 500 viewers arrive: Ilimo only updates the count, every 5 s.
    state.numParticipants = 502
    vi.advanceTimersByTime(AUDIENCE_POLL_MS - 1)
    expect(seen).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(seen.at(-1)).toEqual({ total: 502, speakers: 2, viewers: 500 })

    // Unchanged: no new value.
    vi.advanceTimersByTime(AUDIENCE_POLL_MS * 3)
    expect(seen).toHaveLength(2)
    stop()
  })

  it('follows arrivals and promotions at once', () => {
    const { state, room, emit } = fakeRoom(person('host'), [], 1500)
    const seen: AudienceCount[] = []
    const stop = watchAudience(room, (count) => seen.push(count))

    // A viewer is promoted: they hold a seat now, and get listed.
    state.remoteParticipants.set('v', person('v'))
    emit(RoomEvent.ParticipantConnected, state.remoteParticipants.get('v'))
    expect(seen.at(-1)).toEqual({ total: 1500, speakers: 2, viewers: 1498 })

    // Other attributes (a raised hand) do not count anything again.
    emit(RoomEvent.ParticipantAttributesChanged, { handRaisedAt: 'x' })
    expect(seen).toHaveLength(2)
    stop()
  })

  it('stops polling and listening once unsubscribed', () => {
    const { state, room, emit, listeners } = fakeRoom(person('host'), [], 1)
    const onChange = vi.fn()
    const stop = watchAudience(room, onChange)
    expect(listeners()).toBe(5)
    stop()
    state.numParticipants = 900
    vi.advanceTimersByTime(AUDIENCE_POLL_MS * 5)
    emit(RoomEvent.ParticipantConnected)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(listeners()).toBe(0)
  })
})

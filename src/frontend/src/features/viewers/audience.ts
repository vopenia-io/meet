import { ParticipantKind, RoomEvent } from 'livekit-client'
import type { Participant, Room } from 'livekit-client'
import { getParticipantIsViewer } from '@/features/rooms/utils/getParticipantIsViewer'

/**
 * How often the server's count is read again. LiveKit and Ilimo send it in
 * RoomUpdate (Ilimo every 5 s, when it changed), and the client emits no
 * event for it.
 */
export const AUDIENCE_POLL_MS = 2000

export type AudienceCount = {
  /** Everyone in the room, listed to this client or not. */
  total: number
  /** People who can speak: they are always listed. */
  speakers: number
  /** Everyone else: with Ilimo's announced roster, most are not listed. */
  viewers: number
}

// The server's count leaves out egress and agents: so does ours.
const isCounted = (participant: Participant) =>
  participant.kind !== ParticipantKind.EGRESS &&
  participant.kind !== ParticipantKind.AGENT

/**
 * The audience of a room, from the server's participant count and the
 * participants this client knows. Beyond a threshold, Ilimo's announced roster
 * only lists the people who hold a seat: the viewers are the difference.
 */
export const countAudience = (
  participants: Iterable<Participant>,
  numParticipants: number
): AudienceCount => {
  let known = 0
  let speakers = 0
  for (const participant of participants) {
    if (!isCounted(participant)) continue
    known += 1
    if (!getParticipantIsViewer(participant)) speakers += 1
  }
  // The server's count lags behind arrivals by up to a few seconds, and is 0
  // until the first RoomUpdate: never show fewer people than are listed.
  const total = Math.max(numParticipants, known)
  return { total, speakers, viewers: total - speakers }
}

export const getRoomAudience = (room: Room): AudienceCount =>
  countAudience(
    [room.localParticipant, ...room.remoteParticipants.values()],
    room.numParticipants
  )

const isSameCount = (a: AudienceCount, b: AudienceCount) =>
  a.total === b.total && a.speakers === b.speakers && a.viewers === b.viewers

/**
 * Calls onChange with the room's audience whenever it changes: at once, on
 * arrivals, departures and role changes, and every AUDIENCE_POLL_MS for the
 * people the server counts without listing them. Returns the unsubscribe.
 */
export const watchAudience = (
  room: Room,
  onChange: (count: AudienceCount) => void,
  pollMs: number = AUDIENCE_POLL_MS
): (() => void) => {
  let last = getRoomAudience(room)
  onChange(last)
  const update = () => {
    const next = getRoomAudience(room)
    if (isSameCount(last, next)) return
    last = next
    onChange(next)
  }
  const onAttributesChanged = (changed: Record<string, string>) => {
    if ('viewer' in changed) update()
  }
  room
    .on(RoomEvent.Connected, update)
    .on(RoomEvent.Reconnected, update)
    .on(RoomEvent.ParticipantConnected, update)
    .on(RoomEvent.ParticipantDisconnected, update)
    .on(RoomEvent.ParticipantAttributesChanged, onAttributesChanged)
  const timer = setInterval(update, pollMs)
  return () => {
    clearInterval(timer)
    room
      .off(RoomEvent.Connected, update)
      .off(RoomEvent.Reconnected, update)
      .off(RoomEvent.ParticipantConnected, update)
      .off(RoomEvent.ParticipantDisconnected, update)
      .off(RoomEvent.ParticipantAttributesChanged, onAttributesChanged)
  }
}

import { fetchApi } from '@/api/fetchApi'
import { getLobbyParticipantId } from '@/stores/lobby'

export type ApiSeats = {
  /** Whether a person joining now would be a viewer. */
  full: boolean
  /** Number of people who can speak in the room. */
  threshold: number
}

/**
 * The tab gives the signed participant id it joined with, as when joining: a
 * tab reloaded within the grace period still holds its seat, and is not told
 * the room is full.
 */
export const fetchSeats = (roomId: string) => {
  const participantId = getLobbyParticipantId(roomId)
  const query = participantId
    ? `?${new URLSearchParams({ participant_id: participantId })}`
    : ''
  return fetchApi<ApiSeats>(`/rooms/${roomId}/seats/${query}`)
}

import { fetchApi } from '@/api/fetchApi'
import type { ApiLiveKit } from '@/features/rooms/api/ApiRoom'
import { getLobbyParticipantId, setLobbyParticipantId } from '@/stores/lobby'

export interface RequestEntryParams {
  roomId: string
  username?: string
}

export enum ApiLobbyStatus {
  IDLE = 'idle',
  WAITING = 'waiting',
  DENIED = 'denied',
  TIMEOUT = 'timeout',
  ACCEPTED = 'accepted',
  // Client-side only: the room was deleted while waiting
  DELETED = 'deleted',
}

export interface ApiRequestEntry {
  id?: string
  status: ApiLobbyStatus
  livekit?: ApiLiveKit
}


export const requestEntry = async ({
  roomId,
  username = '',
}: RequestEntryParams) => {
  const participantId = getLobbyParticipantId(roomId)
  const response = await fetchApi<ApiRequestEntry>(
    `/rooms/${roomId}/request-entry/`,
    {
      method: 'POST',
      body: JSON.stringify({
        username,
        ...(participantId && { participant_id: participantId }),
      }),
    }
  )
  // The signed id the backend gives identifies this tab: sent back, it keeps
  // the tab's LiveKit identity, and its seat in a room with viewers.
  if (response.id) setLobbyParticipantId(roomId, response.id)
  return response
}

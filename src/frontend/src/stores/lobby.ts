import { proxy } from 'valtio'

type State = {
  participantIds: Record<string, string | undefined>
}

// Kept in the session storage too: it belongs to the tab, and survives a
// reload, so a reloaded tab is still the same participant (and keeps its seat
// in a room with viewers), while another tab is another participant.
const STORAGE_KEY = 'meet-lobby-participant-ids'

const load = (): Record<string, string | undefined> => {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

const save = () => {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(layoutStore.participantIds)
    )
  } catch {
    // No session storage: the id lives as long as the page.
  }
}

export const layoutStore = proxy<State>({
  participantIds: load(),
})

export const setLobbyParticipantId = (
  roomId: string,
  participantId: string
) => {
  layoutStore.participantIds[roomId] = participantId
  save()
}

export const clearParticipantId = (roomId: string) => {
  delete layoutStore.participantIds[roomId]
  save()
}

export const getLobbyParticipantId = (roomId: string) =>
  layoutStore.participantIds[roomId]

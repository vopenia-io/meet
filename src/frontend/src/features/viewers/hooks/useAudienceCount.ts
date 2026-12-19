import { useEffect, useState } from 'react'
import { useRoomContext } from '@livekit/components-react'
import {
  type AudienceCount,
  getRoomAudience,
  watchAudience,
} from '@/features/viewers/audience'

/**
 * Everyone in the room, viewers the server does not list included: what the
 * participants list, the host's bar and the viewers show as the audience.
 */
export const useAudienceCount = (): AudienceCount => {
  const room = useRoomContext()
  const [count, setCount] = useState(() => getRoomAudience(room))
  useEffect(() => watchAudience(room, setCount), [room])
  return count
}

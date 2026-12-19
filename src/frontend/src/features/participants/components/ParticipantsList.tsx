import { css } from '@/styled-system/css'
import {
  useRemoteParticipants,
  useRoomContext,
} from '@livekit/components-react'
import { RoomEvent } from 'livekit-client'
import { Div, H } from '@/primitives'
import { useTranslation } from 'react-i18next'
import { ParticipantRow } from './ParticipantRow'
import { ParticipantsCollapsibleSection } from './ParticipantsCollapsibleSection'
import { LowerAllHandsButton } from './LowerAllHandsButton'
import { MuteEveryoneButton } from './MuteEveryoneButton'
import { WaitingParticipantsSection } from './WaitingParticipantsSection'
import { RaisedHandRow } from './RaisedHandRow'
import { useRoomHasViewers } from '@/features/viewers/hooks/useRoomHasViewers'
import { ViewersSection } from '@/features/viewers/components/ViewersSection'
import { useAudienceCount } from '@/features/viewers/hooks/useAudienceCount'
import { getParticipantIsViewer } from '@/features/rooms/utils/getParticipantIsViewer'
import { getRaisedHandsQueue } from '../utils/raisedHands'
import { VirtualRows } from './VirtualRows'

const RAISED_HAND_ROW_HEIGHT = 44
// Past this many raised hands, the list scrolls on its own.
const MAX_VISIBLE_RAISED_HANDS = 8

const JoinedParticipantsSections = () => {
  const room = useRoomContext()
  const { t } = useTranslation('rooms', { keyPrefix: 'participants' })

  // `updateOnlyOn` filters on the room event *type*, not on which participant
  // the event is about. `ParticipantNameChanged` and `ParticipantAttributesChanged`
  // are room-wide and fire for the local participant too, so this hook re-emits
  // (and we re-render) on local changes, despite its name.
  //
  // That is deliberate here: we prepend `room.localParticipant` to the list below,
  // and its hand-raise state comes from `attributes.handRaisedAt`. Without the
  // local events waking this component up, raising your own hand would not
  // update the UI. Do not "optimise" these away.
  const remoteParticipants = useRemoteParticipants({
    updateOnlyOn: [
      RoomEvent.ParticipantNameChanged,
      RoomEvent.ParticipantAttributesChanged,
    ],
  })

  const allParticipants = [
    room.localParticipant,
    ...[...remoteParticipants].sort((a, b) =>
      (a.name || a.identity).localeCompare(b.name || b.identity)
    ),
  ]

  // In a room with viewers, they get their own section.
  const hasViewers = useRoomHasViewers()
  const audience = useAudienceCount()
  const viewers = hasViewers
    ? allParticipants.filter(getParticipantIsViewer)
    : []
  const speakers = hasViewers
    ? allParticipants.filter((p) => !getParticipantIsViewer(p))
    : allParticipants
  const remoteSpeakers = speakers.filter((p) => !p.isLocal)

  // First come, first served: with viewers, there can be hundreds.
  const participantsWithRaisedHands = getRaisedHandsQueue(allParticipants)

  return (
    <>
      {participantsWithRaisedHands.length > 0 && (
        <ParticipantsCollapsibleSection
          heading={t('raisedHands')}
          count={participantsWithRaisedHands.length}
          action={
            <LowerAllHandsButton participants={participantsWithRaisedHands} />
          }
        >
          <VirtualRows
            items={participantsWithRaisedHands}
            rowHeight={RAISED_HAND_ROW_HEIGHT}
            maxVisibleRows={MAX_VISIBLE_RAISED_HANDS}
            getKey={(p) => p.identity}
            renderRow={(p) => <RaisedHandRow participant={p} />}
          />
        </ParticipantsCollapsibleSection>
      )}
      <ParticipantsCollapsibleSection
        heading={t('contributors')}
        count={speakers.length}
        action={<MuteEveryoneButton participants={remoteSpeakers} />}
      >
        {speakers.map((p) => (
          <ParticipantRow key={p.identity} participant={p} />
        ))}
      </ParticipantsCollapsibleSection>
      {hasViewers && (viewers.length > 0 || audience.viewers > 0) && (
        <ViewersSection viewers={viewers} count={audience.viewers} />
      )}
    </>
  )
}

export const ParticipantsList = () => {
  const { t } = useTranslation('rooms', { keyPrefix: 'participants' })

  return (
    <Div overflowY="scroll">
      <H
        lvl={2}
        className={css({
          fontSize: '0.875rem',
          fontWeight: 'bold',
          color: 'greyscale.600',
          padding: '0 1.5rem',
          marginBottom: '0.83em',
        })}
      >
        {t('subheading').toUpperCase()}
      </H>
      <WaitingParticipantsSection />
      <JoinedParticipantsSections />
    </Div>
  )
}

import { useCallback, useEffect, useRef } from 'react'
import { useRoomContext } from '@livekit/components-react'
import { Participant, RemoteParticipant, Room, RoomEvent } from 'livekit-client'
import { type ChatMessage, isMobileBrowser } from '@livekit/components-core'
import { useTranslation } from 'react-i18next'
import { NotificationType } from './NotificationType'
import { JOIN_BURST_MS, NotificationDuration } from './NotificationDuration'
import type { NotificationPayload } from './NotificationPayload'
import { senderRulesFor, subscribeToNotifications } from './notificationSender'
import { useNotificationSound } from '@/features/notifications/hooks/useSoundNotification'
import { toastQueue } from './components/ToastProvider'
import { layoutStore } from '@/stores/layout'
import { PanelId } from '@/features/rooms/livekit/hooks/useSidePanel'
import { useScreenReaderAnnounce } from '@/hooks/useScreenReaderAnnounce'
import { Emoji } from '@/features/reactions/types'
import { useReactions } from '@/features/reactions/hooks/useReactions'
import { NotificationProvider } from './NotificationProvider'
import { useConfig } from '@/api/useConfig'
import { useParams } from 'wouter'
import { getRoomData } from '@/features/rooms/livekit/hooks/useRoomData'
import { SPEAKER_ATTRIBUTE } from '@/features/participants/api/updateParticipantSpeaker'
import { useHasLockedSource } from '@/features/rooms/livekit/hooks/useRoomPublishSources'
import { subscriptionStore } from '@/stores/subscription'
import { getParticipantIsViewer } from '@/features/rooms/utils/getParticipantIsViewer'
import { getParticipantIsAuthenticated } from '@/features/rooms/utils/getParticipantIsAuthenticated'

// Beyond this many raised hands of viewers, no more toast is shown.
const MAX_VIEWER_HAND_TOASTS = 3

const countViewerHands = (room: Room) =>
  [...room.remoteParticipants.values()].filter(
    (participant) =>
      getParticipantIsViewer(participant) &&
      !!participant.attributes.handRaisedAt
  ).length

export const MainNotificationToast = () => {
  const room = useRoomContext()
  const { data } = useConfig()
  const { roomId } = useParams()
  const { triggerNotificationSound } = useNotificationSound()
  const { t } = useTranslation('notifications')
  const announce = useScreenReaderAnnounce()

  const { appendReaction } = useReactions()
  const hasLockedSource = useHasLockedSource()

  useEffect(() => {
    const handleChatMessage = (
      chatMessage: ChatMessage,
      participant?: Participant | undefined
    ) => {
      if (!participant || participant.isLocal) return
      triggerNotificationSound(NotificationType.MessageReceived)
      toastQueue.add(
        {
          participant: participant,
          message: chatMessage.message,
          type: NotificationType.MessageReceived,
        },
        { timeout: NotificationDuration.MESSAGE }
      )
      if (layoutStore.activePanelId !== PanelId.CHAT) {
        announce(
          t('chatMessageReceived', {
            name: participant.name || t('defaultName'),
            message: chatMessage.message,
          }),
          'polite'
        )
      }
    }
    room.on(RoomEvent.ChatMessage, handleChatMessage)
    return () => {
      room.off(RoomEvent.ChatMessage, handleChatMessage)
    }
  }, [room, triggerNotificationSound, announce, t])

  const handleEmoji = useCallback(
    (emoji: string, participant: Participant) => {
      if (!emoji || !Object.values(Emoji).includes(emoji as Emoji)) return
      appendReaction(emoji as Emoji, participant)
    },
    [appendReaction]
  )

  // Read when a message arrives: the room's settings change during a meeting.
  const getSenderRules = useCallback(
    () => senderRulesFor(data, getRoomData(roomId)),
    [data, roomId]
  )

  useEffect(() => {
    const handleNotification = (
      notification: NotificationPayload,
      participant?: RemoteParticipant
    ) => {
      switch (notification.type) {
        case NotificationType.ParticipantMuted:
          if (participant) {
            toastQueue.add(
              {
                participant,
                type: NotificationType.ParticipantMuted,
              },
              { timeout: NotificationDuration.ALERT }
            )
          }

          break
        case NotificationType.ReactionReceived:
          if (notification.data?.emoji && participant)
            handleEmoji(notification.data.emoji, participant)
          break
        case NotificationType.TranscriptionStarted:
        case NotificationType.TranscriptionStopped:
        case NotificationType.ScreenRecordingStarted:
        case NotificationType.ScreenRecordingStopped:
        case NotificationType.TranscriptionLimitReached:
        case NotificationType.ScreenRecordingLimitReached:
        case NotificationType.TranscriptionInterrupted:
        case NotificationType.ScreenRecordingInterrupted:
        case NotificationType.TranscriptionFailed:
        case NotificationType.ScreenRecordingFailed:
        case NotificationType.TranscriptionAborted:
        case NotificationType.ScreenRecordingAborted:
          toastQueue.add(
            {
              participant,
              type: notification.type,
            },
            { timeout: NotificationDuration.ALERT }
          )
          break
        case NotificationType.TranscriptionRequested:
        case NotificationType.ScreenRecordingRequested:
          toastQueue.add(
            {
              participant,
              type: notification.type,
            },
            { timeout: NotificationDuration.RECORDING_REQUESTED }
          )
          break
        case NotificationType.PermissionsRemoved: {
          const removedSources = notification?.data?.removedSources
          if (!removedSources?.length) break
          toastQueue.add(
            {
              participant,
              type: notification.type,
              removedSources: removedSources,
            },
            { timeout: NotificationDuration.ALERT }
          )
          break
        }
        default:
          return
      }
    }
    return subscribeToNotifications(room, handleNotification, getSenderRules)
  }, [room, handleEmoji, getSenderRules])

  const triggerNotificationSoundIfRoomIsSmall = useCallback(
    (type: NotificationType) => {
      if (!data) return
      if (room.numParticipants >= data.max_participants_for_sound) return
      triggerNotificationSound(type)
    },
    [room, data, triggerNotificationSound]
  )

  // Joins closer together than JOIN_BURST_MS share one notification: a
  // large room filling up would otherwise queue one per participant.
  const joinBurst = useRef<{ key: string; others: number; at: number }>()

  useEffect(() => {
    const showJoinNotification = (participant: Participant) => {
      if (isMobileBrowser() || getParticipantIsViewer(participant)) {
        return
      }
      // In a large room arrivals come in waves: each toast mounts a video
      // tile, and the queue drains far slower than it fills. Only while
      // subscriptions are selective: with autoSubscribe, the toast's brief
      // attach is what lets adaptiveStream pause a camera nobody shows.
      const threshold = data?.join_notification_threshold
      if (
        threshold &&
        subscriptionStore.isSelective &&
        room.remoteParticipants.size + 1 > threshold
      ) {
        return
      }
      triggerNotificationSoundIfRoomIsSmall(NotificationType.ParticipantJoined)
      const now = Date.now()
      const burst = joinBurst.current
      let others = 0
      if (burst && now - burst.at < JOIN_BURST_MS) {
        toastQueue.close(burst.key)
        others = burst.others + 1
      }
      const key = toastQueue.add(
        {
          participant,
          others,
          type: NotificationType.ParticipantJoined,
        },
        {
          timeout: NotificationDuration.PARTICIPANT_JOINED,
        }
      )
      joinBurst.current = { key, others, at: now }
    }
    room.on(RoomEvent.ParticipantConnected, showJoinNotification)
    return () => {
      room.off(RoomEvent.ParticipantConnected, showJoinNotification)
    }
  }, [room, triggerNotificationSoundIfRoomIsSmall, data])

  useEffect(() => {
    const handleAttributeChanged = (
      changedAttributes: Record<string, string>,
      participant: Participant
    ) => {
      if (!participant.isLocal) return
      if ('viewer' in changedAttributes) {
        toastQueue.add(
          {
            participant,
            type: NotificationType.ViewerRoleChanged,
            isViewer: changedAttributes['viewer'] === 'true',
          },
          { timeout: NotificationDuration.VIEWER_ROLE_CHANGED }
        )
        // A viewer let in a room that restricts publishing is made a speaker
        // in the same change: one toast tells both.
        if (!('room_role' in changedAttributes)) return
      }
      if ('room_role' in changedAttributes) {
        toastQueue.add(
          {
            participant,
            type: NotificationType.RoleChanged,
            newRole: changedAttributes['room_role'],
          },
          {
            timeout: NotificationDuration.ROLE_CHANGED,
          }
        )
        return
      }
      if (!(SPEAKER_ATTRIBUTE in changedAttributes)) return
      const isSpeaker = changedAttributes[SPEAKER_ATTRIBUTE] === 'true'
      if (!isSpeaker && !hasLockedSource) return
      toastQueue.add(
        {
          participant,
          type: NotificationType.SpeakerChanged,
          isSpeaker,
        },
        {
          timeout: NotificationDuration.ROLE_CHANGED,
        }
      )
    }
    room.on(RoomEvent.ParticipantAttributesChanged, handleAttributeChanged)

    return () => {
      room.off(RoomEvent.ParticipantAttributesChanged, handleAttributeChanged)
    }
  }, [room, hasLockedSource])

  useEffect(() => {
    const removeParticipantNotifications = (participant: Participant) => {
      toastQueue.visibleToasts.forEach((toast) => {
        if (toast.content.participant === participant) {
          toastQueue.close(toast.key)
        }
      })
    }
    room.on(RoomEvent.ParticipantDisconnected, removeParticipantNotifications)
    return () => {
      room.off(
        RoomEvent.ParticipantDisconnected,
        removeParticipantNotifications
      )
    }
  }, [room])

  useEffect(() => {
    const handleNotificationReceived = (
      changedAttributes: Record<string, string>,
      participant: Participant
    ) => {
      if (!participant) return
      if (isMobileBrowser()) return
      if (participant.isLocal) return

      if (!('handRaisedAt' in changedAttributes)) return

      const existingToast = toastQueue.visibleToasts.find(
        (toast) =>
          toast.content.participant === participant &&
          toast.content.type === NotificationType.HandRaised
      )

      if (existingToast && !changedAttributes?.handRaisedAt) {
        toastQueue.close(existingToast.key)
        return
      }

      if (!existingToast && !!changedAttributes?.handRaisedAt) {
        if (getParticipantIsViewer(participant)) {
          // Only the people who can let a viewer speak are told, without a
          // sound once the room is large. Many viewers can raise their hand
          // at once: past a few, or with the queue already open, the
          // participant list says it better than a pile of toasts.
          const local = room.localParticipant
          if (
            getParticipantIsViewer(local) ||
            !getParticipantIsAuthenticated(local) ||
            layoutStore.activePanelId === PanelId.PARTICIPANTS ||
            countViewerHands(room) > MAX_VIEWER_HAND_TOASTS
          ) {
            return
          }
          triggerNotificationSoundIfRoomIsSmall(NotificationType.HandRaised)
        } else {
          triggerNotificationSound(NotificationType.HandRaised)
        }
        toastQueue.add(
          {
            participant,
            type: NotificationType.HandRaised,
          },
          { timeout: NotificationDuration.HAND_RAISED }
        )
      }
    }

    room.on(RoomEvent.ParticipantAttributesChanged, handleNotificationReceived)

    return () => {
      room.off(
        RoomEvent.ParticipantAttributesChanged,
        handleNotificationReceived
      )
    }
  }, [room, triggerNotificationSound, triggerNotificationSoundIfRoomIsSmall])

  useEffect(() => {
    const closeAllToasts = () => {
      toastQueue.visibleToasts.forEach(({ key }) => toastQueue.close(key))
    }
    room.on(RoomEvent.Disconnected, closeAllToasts)
    return () => {
      room.off(RoomEvent.Disconnected, closeAllToasts)
    }
  }, [room])

  // Without this line, when the component first renders,
  // the 'notifications' namespace might not be loaded yet
  useTranslation(['notifications'])

  return <NotificationProvider />
}

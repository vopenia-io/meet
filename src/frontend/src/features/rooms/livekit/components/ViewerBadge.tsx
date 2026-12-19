import { useTranslation } from 'react-i18next'
import { css } from '@/styled-system/css'
import { useAudienceCount } from '@/features/viewers/hooks/useAudienceCount'
import { useIsViewer } from '../hooks/useIsViewer'

/** The size of the audience the viewer is part of. */
const Audience = () => {
  const { t } = useTranslation('rooms', { keyPrefix: 'viewers' })
  const { total } = useAudienceCount()
  return <> · {t('audience', { count: total })}</>
}

/**
 * Tells viewers why they have no microphone, camera or screen sharing, and
 * how many people are in the room with them.
 */
export const ViewerBadge = () => {
  const { t } = useTranslation('rooms', { keyPrefix: 'viewers' })
  const isViewer = useIsViewer()

  if (!isViewer) return null

  return (
    <span
      className={css({
        paddingX: '0.75rem',
        paddingY: '0.25rem',
        borderRadius: 'full',
        backgroundColor: 'primaryDark.100',
        color: 'white',
        fontSize: '0.875rem',
        whiteSpace: 'nowrap',
      })}
    >
      {t('badge')}
      <Audience />
    </span>
  )
}

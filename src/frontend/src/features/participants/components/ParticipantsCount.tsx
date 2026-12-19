import React from 'react'
import { useTranslation } from 'react-i18next'
import { useAudienceCount } from '@/features/viewers/hooks/useAudienceCount'
import { srOnly } from '@/styles/a11y'
import { css } from '@/styled-system/css'

const formatCompact = (count: number, locale: string) =>
  new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(count)

const badgeStyles = css({
  position: 'absolute',
  top: '-.25rem',
  right: '-.25rem',
  minWidth: '1.25rem',
  height: '1.25rem',
  paddingX: '0.25rem',
  backgroundColor: 'gray',
  borderRadius: 'full',
  color: 'white',
  fontSize: '0.75rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  textAlign: 'center',
  zIndex: 1,
  userSelect: 'none',
})

/**
 * Isolated so participant join/leave events only re-render the badge,
 * not the button, tooltip or shortcut registration.
 *
 * The count is the server's: with Ilimo's announced roster, most viewers of
 * a large room are counted without being listed. Past 99, it is compact
 * (1,5 k), the screen reader reads it whole.
 */
export const ParticipantsCount = React.memo(
  ({ describedById }: { describedById: string }) => {
    const { t, i18n } = useTranslation('rooms', {
      keyPrefix: 'controls.participants',
    })
    const { total: count } = useAudienceCount()

    return (
      <>
        <span id={describedById} className={srOnly}>
          {t('count', { count })}
        </span>
        <div className={badgeStyles} aria-hidden>
          {count < 100 ? count : formatCompact(count, i18n.language)}
        </div>
      </>
    )
  }
)
ParticipantsCount.displayName = 'ParticipantsCount'

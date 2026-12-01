import { Dumbbell, Footprints, Home, Plus, Users, Utensils } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'

import { useLanguage } from '@components/languageContextValue'

import { friendsEnabled } from '@features/friends/friendsEnabled'

type BottomNavigationProps = {
  onAdd: () => void
  trainingTo?: string
}

export function BottomNavigation({
  onAdd,
  trainingTo = '/training',
}: BottomNavigationProps) {
  const { t } = useLanguage()
  const { pathname } = useLocation()
  return (
    <nav className="bottom-nav" aria-label={t('Primary')}>
      <NavLink to="/" end className="bottom-nav-link">
        <Home aria-hidden="true" size={20} />
        <span>{t('Home')}</span>
      </NavLink>
      <NavLink to="/nutrition" className="bottom-nav-link">
        <Utensils aria-hidden="true" size={20} />
        <span>{t('Nutrition')}</span>
      </NavLink>
      <button
        className="bottom-nav-add"
        type="button"
        aria-label={t('Open quick actions')}
        onClick={onAdd}
      >
        <Plus aria-hidden="true" size={28} />
      </button>
      <NavLink
        to={trainingTo}
        className={
          friendsEnabled && pathname === '/run'
            ? 'bottom-nav-link active'
            : 'bottom-nav-link'
        }
        aria-current={
          friendsEnabled && pathname === '/run' ? 'location' : undefined
        }
      >
        <Dumbbell aria-hidden="true" size={20} />
        <span>{t('Training')}</span>
      </NavLink>
      <NavLink
        to={friendsEnabled ? '/friends' : '/run'}
        className="bottom-nav-link"
      >
        {friendsEnabled ? (
          <Users aria-hidden="true" size={20} />
        ) : (
          <Footprints aria-hidden="true" size={20} />
        )}
        <span>{t(friendsEnabled ? 'Friends' : 'Cardio')}</span>
      </NavLink>
    </nav>
  )
}

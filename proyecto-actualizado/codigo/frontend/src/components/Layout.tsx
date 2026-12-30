import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FiChevronsLeft,
  FiChevronsRight,
  FiClock,
  FiLogOut,
  FiMap,
  FiMapPin,
  FiMenu,
  FiRepeat,
  FiSend,
  FiSettings,
  FiUserCheck,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import { MdDirectionsBus, MdHistory, MdOutlineAirportShuttle } from 'react-icons/md';
import { Link, NavLink, Outlet } from 'react-router';
import { useCompany, useSession } from '../session/session';
import { ConfirmDialog } from './Modal';

/** El menú suma cada pantalla cuando está hecha (bocetos: En vivo, Recorridos, Pasajeros…). */
const LINKS = [
  { to: '/routes', label: 'menu.routes', icon: FiMap },
  { to: '/passengers', label: 'menu.passengers', icon: FiUsers },
  { to: '/vehicles', label: 'menu.vehicles', icon: MdOutlineAirportShuttle },
  { to: '/destinations', label: 'menu.destinations', icon: FiMapPin },
  { to: '/team', label: 'menu.team', icon: FiUserCheck },
  { to: '/invitations', label: 'menu.invitations', icon: FiSend },
  { to: '/company', label: 'menu.companyData', icon: FiSettings },
  { to: '/change-log', label: 'menu.changeLog', icon: FiClock },
  { to: '/trips', label: 'menu.trips', icon: MdHistory },
] as const;

export function Layout() {
  const { t } = useTranslation();
  const { me, logout } = useSession();
  const company = useCompany();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const close = () => setOpen(false);

  return (
    <div className={collapsed ? 'app-layout sidebar-collapsed' : 'app-layout'}>
      {open && <div className="sidebar-overlay" onClick={close} />}
      <aside className={open ? 'sidebar open' : 'sidebar'}>
        <div className="sidebar-header">
          <div className="brand-logo" aria-hidden>
            <MdDirectionsBus />
          </div>
          <div className="sidebar-brand">
            <div className="sidebar-title">{t('app.name')}</div>
            <div className="sidebar-subtitle">{company.name}</div>
          </div>
          <button type="button" className="sidebar-close mobile-only" onClick={close} aria-label={t('app.closeMenu')}>
            <FiX aria-hidden />
          </button>
        </div>
        <nav className="sidebar-nav" aria-label={t('app.menu')}>
          {LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="nav-item" onClick={close} title={t(label)}>
              <Icon aria-hidden />
              <span className="nav-label">{t(label)}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="main-content">
        <header className="navbar">
          <div className="navbar-side">
            <button
              type="button"
              className="navbar-menu mobile-only"
              onClick={() => setOpen(true)}
              aria-label={t('app.openMenu')}
              aria-expanded={open}
            >
              <FiMenu aria-hidden />
              <span>{t('app.menu')}</span>
            </button>
            <button
              type="button"
              className="navbar-menu desktop-only"
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? t('app.expandMenu') : t('app.collapseMenu')}
            >
              {collapsed ? <FiChevronsRight aria-hidden /> : <FiChevronsLeft aria-hidden />}
            </button>
            {me!.companies.length > 1 && (
              <Link to="/choose-company" className="btn btn-ghost btn-sm">
                <FiRepeat aria-hidden />
                {t('app.changeCompany')}
              </Link>
            )}
          </div>
          <div className="navbar-side">
            <p className="navbar-user desktop-only">
              <small>{t('app.welcome')}</small>
              <strong>
                {me!.firstName} {me!.lastName}
              </strong>
            </p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLeaving(true)}>
              <FiLogOut aria-hidden />
              {t('app.logout')}
            </button>
          </div>
        </header>
        <main className="page-content">
          {/* Al cambiar de empresa, las pantallas arrancan de cero: no queda nada de la otra (A-04). */}
          <Outlet key={company.id} />
        </main>
      </div>
      {leaving && (
        <ConfirmDialog
          title={t('app.logoutQuestion')}
          confirm={t('app.logout')}
          onConfirm={logout}
          onClose={() => setLeaving(false)}
        >
          {t('app.logoutHelp')}
        </ConfirmDialog>
      )}
    </div>
  );
}

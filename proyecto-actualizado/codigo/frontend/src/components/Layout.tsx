import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FiChevronsLeft,
  FiChevronsRight,
  FiLogOut,
  FiMap,
  FiMapPin,
  FiMenu,
  FiRepeat,
  FiSettings,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import { MdHistory, MdOutlineAirportShuttle } from 'react-icons/md';
import { Link, NavLink, Outlet } from 'react-router';
import { useCompany, useSession } from '../session/session';
import { ConfirmDialog } from './Modal';

/** El menú suma cada pantalla cuando está hecha (bocetos: En vivo, Recorridos, Pasajeros…). */
const LINKS = [
  { to: '/routes', label: 'menu.routes', icon: FiMap },
  { to: '/passengers', label: 'menu.passengers', icon: FiUsers },
  { to: '/vehicles', label: 'menu.vehicles', icon: MdOutlineAirportShuttle },
  { to: '/destinations', label: 'menu.destinations', icon: FiMapPin },
  { to: '/company', label: 'menu.companyData', icon: FiSettings },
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
          <div className="sidebar-brand">
            <div className="sidebar-title">{t('app.name')}</div>
            <div className="sidebar-subtitle">{company.name}</div>
          </div>
          <button type="button" className="sidebar-toggle mobile-only" onClick={close} aria-label={t('app.closeMenu')}>
            <FiX aria-hidden />
          </button>
          <button
            type="button"
            className="sidebar-toggle desktop-only"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? t('app.expandMenu') : t('app.collapseMenu')}
          >
            {collapsed ? <FiChevronsRight aria-hidden /> : <FiChevronsLeft aria-hidden />}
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
        <div className="sidebar-footer">
          <p className="sidebar-user">
            {me!.firstName} {me!.lastName}
          </p>
          {me!.companies.length > 1 && (
            <Link to="/choose-company" className="nav-item" title={t('app.changeCompany')}>
              <FiRepeat aria-hidden />
              <span className="nav-label">{t('app.changeCompany')}</span>
            </Link>
          )}
          <button type="button" className="nav-item" title={t('app.logout')} onClick={() => setLeaving(true)}>
            <FiLogOut aria-hidden />
            <span className="nav-label">{t('app.logout')}</span>
          </button>
        </div>
      </aside>
      <div className="main-content">
        <header className="navbar mobile-only">
          <button
            type="button"
            className="navbar-menu"
            onClick={() => setOpen(true)}
            aria-label={t('app.openMenu')}
            aria-expanded={open}
          >
            <FiMenu aria-hidden />
            <span>{t('app.menu')}</span>
          </button>
          <span className="navbar-title">{t('app.name')}</span>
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

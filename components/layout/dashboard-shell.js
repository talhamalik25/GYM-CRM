'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  Activity,
  CalendarCheck2,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  CreditCard,
  Dumbbell,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  UserRound,
  Users,
} from 'lucide-react';

import BranchSwitcher from '../branches/branch-switcher';
import Avatar from '../ui/avatar';
import Button from '../ui/button';
import Drawer from '../ui/drawer';
import AccountMenu from './account-menu.js';
import FitivoLogo from '../brand/fitivo-logo.js';
import LanguageSwitcher from '../i18n/language-switcher.js';

export const nav = [
  { label: 'Dashboard', href: '/dashboard', Icon: Activity, group: 'Overview' },
  { label: 'Members', href: '/members', Icon: Users, group: 'Management' },
  { label: 'Membership plans', href: '/memberships', Icon: Dumbbell, group: 'Management' },
  { label: 'Attendance', href: '/attendance', Icon: CalendarCheck2, group: 'Management' },
  { label: 'Trainers', href: '/trainers', Icon: UserRound, group: 'Management' },
  { label: 'Staff', href: '/staff', Icon: Users, group: 'Management', ownerOnly: true },
  { label: 'Payments', href: '/payments', Icon: CreditCard, group: 'Finance' },
  { label: 'Reports', href: '/reports', Icon: ChartNoAxesColumn, group: 'Finance' },
  { label: 'Fitivo plan', href: '/billing', Icon: CreditCard, group: 'Finance', ownerOnly: true },
  { label: 'Settings', href: '/settings', Icon: Settings, group: 'Workspace', ownerOnly: true },
];

export const adminNav = [
  { label: 'Platform overview', href: '/admin', Icon: Activity, group: 'Overview' },
  { label: 'Gym accounts', href: '/admin/gyms', Icon: Dumbbell, group: 'Management' },
  { label: 'User accounts', href: '/admin/users', Icon: Users, group: 'Management' },
  { label: 'Plans & billing', href: '/admin/billing', Icon: CreditCard, group: 'Finance' },
];

export const trainerNav = [{ label: 'Trainer workspace', href: '/trainer', Icon: UserRound, group: 'Overview' }];

export function isActive(pathname, href) {
  return pathname === href || (href !== '/admin' && pathname.startsWith(`${href}/`));
}

export function getPageTitle(pathname) {
  if (pathname === '/profile') return 'Owner profile';
  if (pathname === '/workouts') return 'Workouts';
  if (pathname === '/branches' || pathname.startsWith('/branches/')) return 'Branches';
  return [...nav, ...adminNav, ...trainerNav].find(({ href }) => isActive(pathname, href))?.label || 'Dashboard';
}

export function getRoleName({ isSuperadmin = false, isTrainer = false, canManageStaff = false, isGymAdmin = false } = {}) {
  return isSuperadmin ? 'Super Admin' : isTrainer ? 'Trainer' : canManageStaff ? 'Gym Owner' : isGymAdmin ? 'Gym Admin' : 'Staff';
}

export function getHomeHref({ isSuperadmin = false, isTrainer = false } = {}) {
  return isSuperadmin ? '/admin' : isTrainer ? '/trainer' : '/dashboard';
}

export function getProfileHref({ isSuperadmin = false, isTrainer = false, canManageStaff = false } = {}) {
  return isSuperadmin ? '/admin/users' : isTrainer ? '/trainer' : canManageStaff ? '/profile' : '/dashboard';
}

export function getNavLinks({ isSuperadmin = false, isTrainer = false, canManageStaff = false } = {}) {
  return isSuperadmin ? adminNav : isTrainer ? trainerNav : nav.filter(({ ownerOnly }) => !ownerOnly || canManageStaff);
}

export function getAccountLinks({ canManageStaff = false, isSuperadmin = false } = {}) {
  return canManageStaff
    ? [
        { href: '/profile', label: 'My Profile' },
        { href: '/settings', label: 'Account Settings' },
      ]
    : isSuperadmin
      ? adminNav.map(({ href, label }) => ({ href, label }))
      : [];
}

const navKeyMap = {
  'Dashboard': 'dashboard',
  'Members': 'members',
  'Membership plans': 'memberships',
  'Attendance': 'attendance',
  'Trainers': 'trainers',
  'Staff': 'staff',
  'Payments': 'payments',
  'Reports': 'reports',
  'Fitivo plan': 'billing',
  'Settings': 'settings',
  'Platform overview': 'platformOverview',
  'Gym accounts': 'gymAccounts',
  'User accounts': 'userAccounts',
  'Plans & billing': 'plansBilling',
  'Trainer workspace': 'trainerWorkspace',
  'Owner profile': 'profile',
  'Workouts': 'workouts',
  'Branches': 'branches',
};

const groupKeyMap = {
  'Overview': 'overview',
  'Management': 'management',
  'Finance': 'finance',
  'Workspace': 'workspace',
};

function SidebarAccount({
  accountName,
  accountEmail,
  roleName,
  profileHref,
  canManageStaff = false,
  isCollapsed = false,
  onNavigate,
  onLogout,
  loggingOut,
  logoutError,
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const tNav = useTranslations('navigation');

  useEffect(() => {
    if (!open) return;
    function dismiss(event) {
      if (!rootRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      {/* Collapsed state trigger: Avatar button with tooltip */}
      {isCollapsed ? (
        <div className="flex justify-center p-2">
          <button
            ref={triggerRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={`Account menu for ${accountName || roleName}`}
            onClick={() => setOpen((prev) => !prev)}
            className="group relative flex size-11 items-center justify-center rounded-xl p-0.5 transition-all hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Avatar name={accountName || accountEmail} size="sm" className="ring-1 ring-line shadow-2xs" />
            <div
              role="tooltip"
              className="pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 -translate-y-1/2 z-50 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity motion-reduce:transition-none rtl:left-auto rtl:right-[calc(100%+0.5rem)]"
            >
              {accountName || roleName}
            </div>
          </button>
        </div>
      ) : (
        /* Expanded state trigger: Polished SaaS account switcher card */
        <div className="p-3">
          <div
            onClick={() => setOpen((prev) => !prev)}
            className="flex cursor-pointer items-center justify-between rounded-xl border border-line bg-surface p-2 shadow-2xs transition-colors hover:border-line-strong hover:bg-surface-raised/50"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar name={accountName || accountEmail} size="sm" className="ring-1 ring-line shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold leading-tight text-ink">
                  {accountName || roleName}
                </p>
                <p className="truncate text-[11px] text-ink-subtle" title={accountEmail || undefined}>
                  {accountEmail || 'Signed in'}
                </p>
              </div>
            </div>
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label="Toggle account menu"
              className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-subtle transition-colors hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
            >
              <ChevronsUpDown size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Account Popover Menu */}
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Account options"
          className={`z-50 overflow-hidden rounded-2xl border border-line bg-surface p-2 text-ink shadow-xl shadow-slate-900/10 ${
            isCollapsed
              ? 'absolute bottom-2 left-[calc(100%+0.75rem)] w-60 rtl:left-auto rtl:right-[calc(100%+0.75rem)]'
              : 'absolute bottom-[calc(100%+0.5rem)] inset-x-3 w-[calc(100%-1.5rem)]'
          }`}
        >
          {/* User info banner */}
          <div className="rounded-xl bg-surface-raised/70 p-2.5 mb-1.5">
            <div className="flex items-center gap-2.5">
              <Avatar name={accountName || accountEmail} size="sm" className="ring-1 ring-line shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-ink leading-tight">
                  {accountName || roleName}
                </p>
                <p className="truncate text-[11px] text-ink-subtle mt-0.5" title={accountEmail || undefined}>
                  {accountEmail || 'Signed in'}
                </p>
                <span className="mt-1.5 inline-block rounded-md bg-brand-soft px-1.5 py-0.5 text-[9px] font-semibold text-brand-soft-text">
                  {roleName}
                </span>
              </div>
            </div>
          </div>

          {/* Menu items */}
          <div className="space-y-0.5">
            <Link
              href={profileHref}
              onClick={() => {
                setOpen(false);
                onNavigate?.();
              }}
              role="menuitem"
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-surface-raised transition-colors focus-visible:outline-2 focus-visible:outline-brand"
            >
              <UserRound size={15} className="text-ink-subtle shrink-0" aria-hidden="true" />
              <span className="truncate">My Profile</span>
            </Link>

            {canManageStaff && (
              <Link
                href="/settings"
                onClick={() => {
                  setOpen(false);
                  onNavigate?.();
                }}
                role="menuitem"
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-ink hover:bg-surface-raised transition-colors focus-visible:outline-2 focus-visible:outline-brand"
              >
                <Settings size={15} className="text-ink-subtle shrink-0" aria-hidden="true" />
                <span className="truncate">Account Settings</span>
              </Link>
            )}
          </div>

          <div className="my-1.5 border-t border-line/60" />

          {/* Sign out button */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            role="menuitem"
            className="w-full justify-start text-xs font-medium text-ink-muted hover:bg-danger-soft/60 hover:text-danger"
            onClick={() => {
              setOpen(false);
              onLogout?.();
            }}
            loading={loggingOut}
            loadingLabel={tNav('signingOut', { default: 'Signing out…' })}
          >
            <LogOut size={14} strokeWidth={1.75} aria-hidden="true" className="mr-2 shrink-0 rtl:mr-0 rtl:ml-2" />
            <span>{tNav('signOut', { default: 'Sign out' })}</span>
          </Button>

          {logoutError && (
            <p className="mt-2 px-2 text-[11px] text-danger break-words" role="alert">
              {logoutError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function SidebarContent({
  pathname,
  links,
  homeHref,
  roleName,
  accountName,
  accountEmail,
  profileHref,
  canManageStaff = false,
  showBranchSwitcher = false,
  onNavigate,
  onCloseSidebar,
  onExpandSidebar,
  isCollapsed = false,
  isMobileDrawer = false,
  onLogout,
  loggingOut,
  logoutError,
}) {
  const tNav = useTranslations('navigation');
  const tTopbar = useTranslations('topbar');
  const groups = [...new Set(links.map(({ group }) => group))];

  return (
    <div className="flex h-full flex-col">
      {/* Brand & Workspace Header */}
      <div className={`flex h-16 shrink-0 items-center border-b border-line px-3 ${isCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
        {isCollapsed ? (
          <Link
            href={homeHref}
            className="flex size-10 items-center justify-center rounded-xl bg-brand font-bold text-white shadow-xs outline-none transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-brand"
            onClick={onNavigate}
            aria-label="Fitivo home"
          >
            F
          </Link>
        ) : (
          <>
            <Link
              href={homeHref}
              className="flex min-w-0 items-center gap-2 rounded-lg py-1 outline-none transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              onClick={onNavigate}
              aria-label="Fitivo home"
            >
              <FitivoLogo width={92} height={30} priority />
            </Link>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="inline-flex max-w-[74px] truncate rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-semibold text-brand-soft-text border border-brand/10">
                {roleName}
              </span>
              <button
                type="button"
                className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line/60 bg-surface text-ink-muted transition-all hover:border-line-strong hover:bg-surface-raised hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transition-none cursor-pointer"
                aria-label={isMobileDrawer ? tTopbar('closeMenu') : 'Collapse sidebar'}
                title={isMobileDrawer ? 'Close menu' : 'Collapse sidebar'}
                aria-controls={isMobileDrawer ? undefined : 'desktop-sidebar'}
                aria-expanded="true"
                onClick={onCloseSidebar}
              >
                <PanelLeftClose size={16} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>

      {showBranchSwitcher && !isCollapsed && (
        <div className="shrink-0 px-3.5 py-3">
          <BranchSwitcher />
        </div>
      )}

      {/* Navigation Groups */}
      <nav
        aria-label="Main navigation"
        className={`sidebar-scroll min-h-0 flex-1 overflow-y-auto py-4 overscroll-contain ${
          isCollapsed ? 'space-y-3 px-2' : 'space-y-6 px-3.5'
        }`}
      >
        {groups.map((group, groupIndex) => {
          const groupLabel = groupKeyMap[group] ? tNav(groupKeyMap[group], { default: group }) : group;
          return (
            <div key={group} className="space-y-1">
              {isCollapsed ? (
                groupIndex > 0 && <div className="my-2 border-t border-line/60 mx-1.5" />
              ) : (
                <p className="px-3 text-[11px] font-bold uppercase tracking-wider text-ink-subtle">
                  {groupLabel}
                </p>
              )}
              <ul className="space-y-1">
                {links
                  .filter((link) => link.group === group)
                  .map(({ label, href, Icon }) => {
                    const active = isActive(pathname, href);
                    const itemLabel = navKeyMap[label] ? tNav(navKeyMap[label], { default: label }) : label;

                    if (isCollapsed) {
                      return (
                        <li key={href} className="group relative flex justify-center">
                          <Link
                            href={href}
                            onClick={onNavigate}
                            aria-current={active ? 'page' : undefined}
                            aria-label={itemLabel}
                            className={`relative flex size-11 items-center justify-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-brand motion-reduce:transition-none ${
                              active
                                ? 'bg-brand-soft text-brand font-semibold shadow-2xs'
                                : 'text-ink-muted hover:bg-surface-raised hover:text-ink'
                            }`}
                          >
                            {active && (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-brand rtl:left-auto rtl:right-0 rtl:rounded-r-none rtl:rounded-l-full"
                              />
                            )}
                            <Icon
                              size={18}
                              strokeWidth={active ? 2.2 : 1.75}
                              className={`shrink-0 transition-colors ${
                                active ? 'text-brand' : 'text-ink-subtle group-hover:text-ink'
                              }`}
                              aria-hidden="true"
                            />
                          </Link>
                          {/* Accessible tooltip for collapsed rail */}
                          <div
                            role="tooltip"
                            className="pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 -translate-y-1/2 z-50 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity motion-reduce:transition-none rtl:left-auto rtl:right-[calc(100%+0.5rem)]"
                          >
                            {itemLabel}
                          </div>
                        </li>
                      );
                    }

                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          onClick={onNavigate}
                          aria-current={active ? 'page' : undefined}
                          className={`group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                            active
                              ? 'bg-brand-soft text-brand font-semibold shadow-xs'
                              : 'text-ink-muted hover:bg-surface-raised hover:text-ink'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full bg-brand rtl:left-auto rtl:right-0 rtl:rounded-r-none rtl:rounded-l-full"
                            />
                          )}
                          <Icon
                            size={18}
                            strokeWidth={active ? 2.2 : 1.75}
                            className={`shrink-0 transition-colors ${
                              active ? 'text-brand' : 'text-ink-subtle group-hover:text-ink'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{itemLabel}</span>
                        </Link>
                      </li>
                    );
                  })}
              </ul>
            </div>
          );
        })}
        {isCollapsed && (
          <div className="pt-2 border-t border-line/60 mx-1 flex justify-center">
            <button
              type="button"
              onClick={onExpandSidebar}
              aria-label="Expand sidebar"
              className="group relative flex size-11 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-raised hover:text-brand focus-visible:outline-2 focus-visible:outline-brand cursor-pointer"
            >
              <PanelLeftOpen size={18} strokeWidth={1.75} aria-hidden="true" />
              <div
                role="tooltip"
                className="pointer-events-none absolute left-[calc(100%+0.5rem)] top-1/2 -translate-y-1/2 z-50 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-md whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity motion-reduce:transition-none rtl:left-auto rtl:right-[calc(100%+0.5rem)]"
              >
                Expand sidebar
              </div>
            </button>
          </div>
        )}
      </nav>

      {/* Account / Profile Footer */}
      <div className="mt-auto shrink-0 border-t border-line bg-surface relative z-10">
        <SidebarAccount
          accountName={accountName}
          accountEmail={accountEmail}
          roleName={roleName}
          profileHref={profileHref}
          canManageStaff={canManageStaff}
          isCollapsed={isCollapsed}
          onNavigate={onNavigate}
          onLogout={onLogout}
          loggingOut={loggingOut}
          logoutError={logoutError}
        />
      </div>
    </div>
  );
}

export default function DashboardShell({
  children,
  isSuperadmin = false,
  canManageStaff = false,
  isTrainer = false,
  isGymAdmin = false,
  accountName = '',
  accountEmail = '',
}) {
  const pathname = usePathname();
  const router = useRouter();
  const tNav = useTranslations('navigation');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [logoutError, setLogoutError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const tTopbar = useTranslations('topbar');

  const roleName = isSuperadmin ? 'Super Admin' : isTrainer ? 'Trainer' : canManageStaff ? 'Gym Owner' : isGymAdmin ? 'Gym Admin' : 'Staff';
  const homeHref = isSuperadmin ? '/admin' : isTrainer ? '/trainer' : '/dashboard';
  const profileHref = isSuperadmin ? '/admin/users' : isTrainer ? '/trainer' : canManageStaff ? '/profile' : '/dashboard';
  const links = isSuperadmin ? adminNav : isTrainer ? trainerNav : nav.filter(({ ownerOnly }) => !ownerOnly || canManageStaff);

  useEffect(() => {
    if (!menuOpen) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [menuOpen]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError('');
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error();
      router.replace('/login');
      router.refresh();
    } catch {
      setLogoutError('Could not log out. Check your connection and try again.');
      setLoggingOut(false);
    }
  }

  const sidebarProps = {
    pathname,
    links,
    homeHref,
    roleName,
    accountName,
    accountEmail,
    profileHref,
    canManageStaff,
    onLogout: handleLogout,
    loggingOut,
  };

  const accountLinks = canManageStaff
    ? [
        { href: '/profile', label: 'My Profile' },
        { href: '/settings', label: 'Account Settings' },
      ]
    : isSuperadmin
      ? adminNav.map(({ href, label }) => ({ href, label }))
      : [];

  const rawTitle = getPageTitle(pathname);
  const pageTitle = navKeyMap[rawTitle] ? tNav(navKeyMap[rawTitle], { default: rawTitle }) : rawTitle;

  return (
    <div className="relative min-h-screen bg-canvas font-sans text-ink">
      {/* Accessible skip link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-surface focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-lg focus:outline-2 focus:outline-brand"
      >
        Skip to content
      </a>

      {/* Desktop Fixed Sidebar */}
      <aside
        id="desktop-sidebar"
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-line bg-surface lg:flex rtl:left-auto rtl:right-0 rtl:border-r-0 rtl:border-l transition-[width] duration-200 ease-out motion-reduce:transition-none ${
          sidebarExpanded ? 'w-64' : 'w-[72px]'
        }`}
        aria-label={`${roleName} workspace`}
      >
        {/* Floating Border Edge Seam Toggle (Modern SaaS style - Linear / Notion / Supabase) */}
        <button
          type="button"
          onClick={() => setSidebarExpanded((prev) => !prev)}
          aria-label={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          title={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
          className="absolute -right-3.5 top-5 z-40 hidden lg:flex size-7 items-center justify-center rounded-full border border-line bg-surface text-ink-muted shadow-2xs transition-all duration-150 hover:scale-110 hover:border-brand/40 hover:bg-brand-soft hover:text-brand hover:shadow-xs focus-visible:outline-2 focus-visible:outline-brand rtl:-right-auto rtl:-left-3.5 cursor-pointer"
        >
          {sidebarExpanded ? (
            <ChevronLeft size={13} strokeWidth={2.5} className="rtl:rotate-180" aria-hidden="true" />
          ) : (
            <ChevronRight size={13} strokeWidth={2.5} className="rtl:rotate-180" aria-hidden="true" />
          )}
        </button>

        <SidebarContent
          {...sidebarProps}
          isCollapsed={!sidebarExpanded}
          onCloseSidebar={() => setSidebarExpanded(false)}
          onExpandSidebar={() => setSidebarExpanded(true)}
        />
      </aside>

      {/* Mobile Navigation Drawer */}
      <Drawer
        open={menuOpen}
        side="left"
        onClose={() => setMenuOpen(false)}
        title="Navigation"
        className="[&_.ui-modal-header]:items-center [&_.ui-modal-header]:p-4 [&_.ui-modal-content]:flex [&_.ui-modal-content]:p-0"
      >
        <div className="h-full w-full min-w-0 flex-1">
          <SidebarContent
            {...sidebarProps}
            showBranchSwitcher={!isSuperadmin}
            logoutError={logoutError}
            onNavigate={() => setMenuOpen(false)}
            onCloseSidebar={() => setMenuOpen(false)}
            isMobileDrawer
          />
        </div>
      </Drawer>

      {/* Main Content Area (Offset by sidebar on desktop) */}
      <div
        className={`flex min-h-screen flex-col transition-[padding] duration-200 ease-out motion-reduce:transition-none ${
          sidebarExpanded ? 'lg:pl-64 rtl:lg:pl-0 rtl:lg:pr-64' : 'lg:pl-[72px] rtl:lg:pl-0 rtl:lg:pr-[72px]'
        }`}
      >
        {/* Sticky Topbar */}
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
            {/* Mobile menu toggle only (desktop toggle is on the sidebar header) */}
            <button
              type="button"
              className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ink transition-colors hover:bg-surface-raised hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand lg:hidden motion-reduce:transition-none"
              aria-label={menuOpen ? tTopbar('closeMenu') : tTopbar('openMenu')}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
            >
              <Menu size={20} strokeWidth={1.8} aria-hidden="true" />
            </button>

            {/* Breadcrumb Hierarchy & Title */}
            {pathname === '/dashboard' ? (
              <>
                <p className="truncate text-base font-bold tracking-tight text-ink sm:hidden">{pageTitle}</p>
                <div className="hidden items-center gap-2 sm:flex">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-line/60 bg-surface-raised px-2.5 py-1 text-xs font-medium text-ink-muted">
                    <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    {roleName} Workspace
                  </span>
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-ink-subtle">
                  <span className="truncate">{roleName}</span>
                  <ChevronRight size={12} strokeWidth={2} className="shrink-0 text-ink-subtle/60 rtl:rotate-180" aria-hidden="true" />
                  <span className="truncate font-medium text-ink">{pageTitle}</span>
                </nav>
                <p className="truncate text-base font-bold tracking-tight text-ink sm:text-lg">
                  {pageTitle}
                </p>
              </div>
            )}
          </div>

          {/* Topbar Actions */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {!isSuperadmin && <div className="hidden md:block"><BranchSwitcher /></div>}
            <LanguageSwitcher />
            <AccountMenu
              name={accountName}
              email={accountEmail}
              role={roleName}
              links={accountLinks}
              onLogout={handleLogout}
              loggingOut={loggingOut}
            />
          </div>
        </header>

        {/* Page Content */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 p-4 sm:p-6 lg:p-8 outline-none"
        >
          {logoutError && (
            <p
              className="mb-6 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger break-words"
              role="alert"
            >
              {logoutError}
            </p>
          )}
          {children}
        </main>

        {/* Minimal Footer */}
        <footer className="flex items-center justify-between border-t border-line/60 bg-surface px-4 py-3 text-xs text-ink-subtle sm:px-6 lg:px-8">
          <FitivoLogo width={68} height={22} />
          <span>Your gym, in sync.</span>
        </footer>
      </div>
    </div>
  );
}

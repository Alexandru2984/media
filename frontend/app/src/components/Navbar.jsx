import { A, useLocation, useNavigate } from '@solidjs/router';
import { For, Show } from 'solid-js';
import { useAuth } from '../AuthContext';
import { unread } from '../LiveUpdates';
import { useTheme } from '../ThemeContext';
import { requestComposerFocus } from '../utils/composerFocus';
import { profilePath } from '../utils/urls';
import AccountBanner from './AccountBanner';
import Avatar from './Avatar';
import Icon from './Icon';
import Menu from './Menu';

function BrandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 8.5h10M7 12h6M9 19l-4 2v-5.2A7 7 0 0 1 3 11C3 6.6 7 3 12 3s9 3.6 9 8-4 8-9 8H9Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

const badge = (count) => (count > 99 ? '99+' : count);

export default function Navbar() {
  const auth = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const isStaff = () => ['moderator', 'admin'].includes(auth.user()?.role);
  const ownProfile = () => profilePath(auth.user()?.id);
  const isCurrent = (path) => path === '/' ? location.pathname === '/' : location.pathname === path || location.pathname.startsWith(`${path}/`);

  const links = () => [
    { href: '/', label: 'Acasă', icon: 'home' },
    { href: '/explorare', label: 'Explorează', icon: 'compass' },
    { href: '/mesaje', label: 'Mesaje', icon: 'mail', count: unread().messages, unreadLabel: 'mesaje necitite' },
    { href: '/notificari', label: 'Notificări', icon: 'bell', count: unread().notifications, unreadLabel: 'notificări necitite' },
  ];
  const mobileLinks = () => [links()[0], links()[1], null, links()[2], { href: ownProfile(), label: 'Profil', icon: 'user' }];

  const logout = async () => {
    try {
      await auth.logout();
      navigate('/');
    } catch {
      window.alert('Deconectarea nu a reușit și ești încă în cont. Verifică conexiunea și încearcă din nou.');
    }
  };

  const compose = () => {
    if (location.pathname !== '/') navigate('/');
    window.setTimeout(() => {
      window.scrollTo({ top: 0 });
      requestComposerFocus(auth.user()?.id);
    }, 100);
  };

  const accountItems = () => [
    { label: 'Profilul meu', icon: 'user', href: ownProfile() },
    { label: 'Salvate', icon: 'bookmark', href: '/salvate' },
    { label: 'Cereri de urmărire', icon: 'users', href: '/cereri' },
    { label: 'Siguranță', icon: 'shield', href: '/siguranta' },
    { label: 'Moderare', icon: 'flag', href: '/moderare', when: isStaff() },
    { label: 'Setări', icon: 'settings', href: `${ownProfile()}?sectiune=setari` },
    { label: theme() === 'dark' ? 'Temă luminoasă' : 'Temă întunecată', icon: theme() === 'dark' ? 'sun' : 'moon', onSelect: toggleTheme },
    { label: 'Deconectare', icon: 'logout', onSelect: logout, danger: true },
  ];

  return (
    <>
      <header class="site-header">
        <nav class="site-nav app-container" aria-label="Navigație principală">
          <A href="/" class="brand" aria-label="Media — pagina principală"><span class="brand-mark"><BrandIcon /></span><span class="brand-name">Media</span></A>

          <Show when={auth.isAuthenticated()}>
            <div class="nav-links">
              <For each={links()}>{(link) => (
                <A href={link.href} class={`nav-link ${isCurrent(link.href) ? 'is-active' : ''}`} aria-current={isCurrent(link.href) ? 'page' : undefined}
                  aria-label={link.count > 0 ? `${link.label}: ${link.count} ${link.unreadLabel}` : undefined}>
                  <span class="nav-icon"><Icon name={link.icon} /><Show when={link.count > 0}><span class="nav-badge" aria-hidden="true">{badge(link.count)}</span></Show></span>
                  {link.label}
                </A>
              )}</For>
            </div>
          </Show>
          <Show when={!auth.isAuthenticated() && !auth.loading()}>
            <div class="nav-links public-nav-links">
              <A href="/explorare" class={`nav-link ${isCurrent('/explorare') ? 'is-active' : ''}`}>Explorează</A>
              <A href="/despre" class={`nav-link ${isCurrent('/despre') ? 'is-active' : ''}`}>Despre</A>
              <A href="/reguli" class={`nav-link ${isCurrent('/reguli') ? 'is-active' : ''}`}>Reguli</A>
            </div>
          </Show>

          <div class="nav-actions">
            <button type="button" class="icon-button command-palette-trigger" onClick={() => window.dispatchEvent(new CustomEvent('media:command-palette:open'))}
              aria-label="Deschide paleta de comenzi (Control sau Command K)" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" title="Caută sau alege o comandă (Ctrl/⌘ K)">
              <Icon name="search" /><kbd>Ctrl K</kbd>
            </button>
            <Show when={auth.isAuthenticated()} fallback={
              <Show when={!auth.loading()}>
                <button type="button" class="icon-button guest-theme" onClick={toggleTheme} aria-label={theme() === 'light' ? 'Activează tema întunecată' : 'Activează tema luminoasă'}><Icon name={theme() === 'dark' ? 'sun' : 'moon'} /></button>
                <A href="/login" class="btn btn-ghost nav-login">Conectare</A>
                <A href="/register" class="btn btn-primary">Cont nou</A>
              </Show>
            }>
              <A href="/notificari" class={`icon-button mobile-only ${isCurrent('/notificari') ? 'is-active' : ''}`} aria-label={unread().notifications > 0 ? `${unread().notifications} notificări necitite` : 'Notificări'}>
                <span class="nav-icon"><Icon name="bell" /><Show when={unread().notifications > 0}><span class="nav-badge" aria-hidden="true">{badge(unread().notifications)}</span></Show></span>
              </A>
              <Menu label="Contul meu" triggerClass="nav-user" items={accountItems()}><Avatar user={auth.user()} /></Menu>
            </Show>
          </div>
        </nav>
      </header>
      <AccountBanner />

      <Show when={auth.isAuthenticated()}>
        <nav class="mobile-bottom-nav" aria-label="Navigație mobilă">
          <For each={mobileLinks()}>{(link) => (
            <Show when={link} fallback={
              <button type="button" class="mobile-compose" onClick={compose}><span class="mobile-compose-icon"><Icon name="plus" size={22} /></span><span>Publică</span></button>
            }>
              <A href={link.href} class={isCurrent(link.href) ? 'is-active' : ''} aria-current={isCurrent(link.href) ? 'page' : undefined} aria-label={link.count > 0 ? `${link.label}: ${link.count} ${link.unreadLabel}` : undefined}>
                <span class="nav-icon"><Icon name={link.icon} size={21} /><Show when={link.count > 0}><span class="nav-badge" aria-hidden="true">{badge(link.count)}</span></Show></span>
                <span>{link.label}</span>
              </A>
            </Show>
          )}</For>
        </nav>
      </Show>
    </>
  );
}

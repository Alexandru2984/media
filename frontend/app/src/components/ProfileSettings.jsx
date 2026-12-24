import { createSignal, For, onMount, Show, untrack } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { getImageUrl } from '../utils/urls';
import { errorText } from '../utils/errors';
import { getPasswordPolicyError, PASSWORD_HINT, PASSWORD_REJECTED } from '../utils/passwords';
import Icon from './Icon';
import TwoFactorPanel from './TwoFactorPanel';
import './ProfileSettings.css';

const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
  follow_requests: true,
  follow_acceptances: true,
  new_followers: true,
  post_likes: true,
  post_comments: true,
  comment_replies: true,
  mentions: true,
});
const NOTIFICATION_PREFERENCE_OPTIONS = Object.freeze([
  { key: 'follow_requests', label: 'Cereri de urmărire', description: 'Când cineva solicită acces la profilul tău privat.' },
  { key: 'follow_acceptances', label: 'Cereri acceptate', description: 'Când o cerere de urmărire trimisă de tine este aprobată.' },
  { key: 'new_followers', label: 'Urmăritori noi', description: 'Când cineva începe să te urmărească direct.' },
  { key: 'post_likes', label: 'Aprecieri și reacții', description: 'Când cineva apreciază o postare sau un comentariu de-al tău.' },
  { key: 'post_comments', label: 'Comentarii', description: 'Când cineva comentează la una dintre postările tale.' },
  { key: 'comment_replies', label: 'Răspunsuri', description: 'Când cineva răspunde la un comentariu de-al tău.' },
  { key: 'mentions', label: 'Mențiuni și citări', description: 'Când cineva te menționează sau îți citează o postare.' },
]);
const SETTINGS_TABS = [
  { id: 'privacy', icon: 'lock', label: 'Confidențialitate', hint: 'Cine vede și cine scrie' },
  { id: 'notifications', icon: 'bell', label: 'Notificări', hint: 'Alege ce primești' },
  { id: 'avatar', icon: 'user', label: 'Avatar', hint: 'Poza profilului' },
  { id: 'password', icon: 'settings', label: 'Parolă', hint: 'Protecția contului' },
  { id: 'two-factor', icon: 'shield', label: 'Doi pași', hint: 'Cod la conectare' },
  { id: 'email', icon: 'mail', label: 'Email', hint: 'Adresa de conectare' },
  { id: 'sessions', icon: 'eye', label: 'Sesiuni', hint: 'Dispozitive conectate' },
  { id: 'security', icon: 'text', label: 'Activitate', hint: 'Istoric de securitate' },
  { id: 'data', icon: 'trash', label: 'Date și cont', hint: 'Export sau ștergere' },
];
const MESSAGE_POLICIES = [
  ['everyone', 'Oricine'],
  ['following', 'Doar cine urmăresc eu'],
  ['nobody', 'Nimeni'],
];
const SECURITY_EVENT_COPY = Object.freeze({
  account_created: ['Cont creat', 'Contul și prima sesiune au fost create.'],
  login_succeeded: ['Autentificare reușită', 'O sesiune nouă a fost deschisă.'],
  logged_out: ['Deconectare', 'O sesiune a fost închisă normal.'],
  session_revoked: ['Sesiune închisă de la distanță', 'Ai revocat accesul unei alte sesiuni.'],
  other_sessions_revoked: ['Celelalte sesiuni închise', 'Ai păstrat activă numai sesiunea curentă.'],
  password_changed: ['Parolă schimbată', 'Parola a fost actualizată și sesiunile vechi au fost revocate.'],
  password_reset: ['Parolă resetată', 'Parola a fost înlocuită prin fluxul securizat de recuperare.'],
  email_change_requested: ['Schimbare de email solicitată', 'A fost trimisă confirmarea către noua adresă.'],
  email_changed: ['Adresă de email schimbată', 'Noua adresă a fost confirmată și sesiunile vechi au fost închise.'],
  email_verified: ['Adresă de email verificată', 'Adresa contului a fost confirmată.'],
  account_data_exported: ['Date exportate', 'A fost generată o copie a datelor contului.'],
  login_throttled: ['Conectare blocată temporar', 'Au existat prea multe încercări greșite. Dacă nu ai fost tu, schimbă parola.'],
  two_factor_enabled: ['Verificare în doi pași activată', 'Celelalte sesiuni au fost închise.'],
  two_factor_disabled: ['Verificare în doi pași oprită', 'Contul este protejat doar de parolă.'],
  recovery_code_used: ['Cod de rezervă folosit', 'Un cod de rezervă a fost consumat la verificare.'],
  recovery_codes_replaced: ['Coduri de rezervă noi', 'Codurile vechi nu mai funcționează.'],
  privacy_changed: ['Confidențialitate schimbată', 'Vizibilitatea profilului și a postărilor a fost actualizată.'],
});

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Dată indisponibilă';
  return date.toLocaleString('ro-RO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function securityEventCopy(eventType) {
  return SECURITY_EVENT_COPY[eventType] || ['Activitate de securitate', 'A fost înregistrată o acțiune de protecție a contului.'];
}

function normalizedNotificationPreferences(value) {
  return Object.fromEntries(
    Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)
      .map((key) => [
        key,
        typeof value?.[key] === 'boolean' ? value[key] : DEFAULT_NOTIFICATION_PREFERENCES[key],
      ]),
  );
}

export default function ProfileSettings(props) {
  const auth = useAuth();
  const [activeTab, setActiveTab] = createSignal(untrack(() => props.initialTab) || 'privacy');
  const [updatingPrivacy, setUpdatingPrivacy] = createSignal(false);
  const [messagePolicy, setMessagePolicy] = createSignal(null);
  const [searchIndexing, setSearchIndexing] = createSignal(null);
  const [savingAudience, setSavingAudience] = createSignal(false);
  const [avatarFile, setAvatarFile] = createSignal(null);
  const [avatarPreview, setAvatarPreview] = createSignal(null);
  const [uploadingAvatar, setUploadingAvatar] = createSignal(false);
  const [oldPassword, setOldPassword] = createSignal('');
  const [newPassword, setNewPassword] = createSignal('');
  const [confirmPassword, setConfirmPassword] = createSignal('');
  const [changingPassword, setChangingPassword] = createSignal(false);
  const [newEmail, setNewEmail] = createSignal('');
  const [emailPassword, setEmailPassword] = createSignal('');
  const [changingEmail, setChangingEmail] = createSignal(false);
  const [sessions, setSessions] = createSignal([]);
  const [sessionsLoaded, setSessionsLoaded] = createSignal(false);
  const [loadingSessions, setLoadingSessions] = createSignal(false);
  const [revokingSession, setRevokingSession] = createSignal('');
  const [securityEvents, setSecurityEvents] = createSignal([]);
  const [securityEventsLoaded, setSecurityEventsLoaded] = createSignal(false);
  const [loadingSecurityEvents, setLoadingSecurityEvents] = createSignal(false);
  const [securityEventRetentionDays, setSecurityEventRetentionDays] = createSignal(90);
  const [notificationPreferences, setNotificationPreferences] = createSignal({ ...DEFAULT_NOTIFICATION_PREFERENCES });
  const [notificationPreferencesLoaded, setNotificationPreferencesLoaded] = createSignal(false);
  const [loadingNotificationPreferences, setLoadingNotificationPreferences] = createSignal(false);
  const [savingNotificationPreferences, setSavingNotificationPreferences] = createSignal(false);
  const [exportPassword, setExportPassword] = createSignal('');
  const [exportingData, setExportingData] = createSignal(false);
  const [deletePassword, setDeletePassword] = createSignal('');
  const [deleteConfirmation, setDeleteConfirmation] = createSignal('');
  const [deletingAccount, setDeletingAccount] = createSignal(false);
  const [message, setMessage] = createSignal({ type: '', text: '' });
  let avatarInput;
  let messageTimeout;

  const showMessage = (type, text) => {
    window.clearTimeout(messageTimeout);
    setMessage({ type, text });
    messageTimeout = window.setTimeout(() => setMessage({ type: '', text: '' }), 6000);
  };

  const loadSessions = async () => {
    if (loadingSessions()) return;
    setLoadingSessions(true);
    try {
      const data = await api.getSessions();
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      setSessionsLoaded(true);
    } catch (requestError) {
      showMessage('error', 'Sesiunile active nu au putut fi încărcate.');
    } finally {
      setLoadingSessions(false);
    }
  };

  const loadSecurityEvents = async () => {
    if (loadingSecurityEvents()) return;
    setLoadingSecurityEvents(true);
    try {
      const data = await api.getSecurityEvents();
      setSecurityEvents(Array.isArray(data.events) ? data.events : []);
      setSecurityEventRetentionDays(Number(data.retention_days) || 90);
      setSecurityEventsLoaded(true);
    } catch (requestError) {
      showMessage('error', 'Activitatea de securitate nu a putut fi încărcată.');
    } finally {
      setLoadingSecurityEvents(false);
    }
  };

  const loadNotificationPreferences = async () => {
    if (loadingNotificationPreferences()) return;
    setLoadingNotificationPreferences(true);
    try {
      const data = await api.getNotificationPreferences();
      setNotificationPreferences(normalizedNotificationPreferences(data));
      setNotificationPreferencesLoaded(true);
    } catch (requestError) {
      setNotificationPreferencesLoaded(false);
      showMessage('error', 'Preferințele de notificare nu au putut fi încărcate.');
    } finally {
      setLoadingNotificationPreferences(false);
    }
  };

  const loadAudience = async () => {
    try {
      const [policy, indexing] = await Promise.all([api.getMessagePolicy(), api.getSearchIndexing()]);
      setMessagePolicy(policy.message_policy);
      setSearchIndexing(Boolean(indexing.search_indexing));
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Setările de audiență nu au putut fi încărcate.'));
    }
  };
  onMount(loadAudience);

  const saveAudience = async (operation, apply) => {
    if (savingAudience()) return;
    setSavingAudience(true);
    try {
      apply(await operation());
      showMessage('success', 'Setarea a fost salvată.');
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Setarea nu a putut fi salvată.'));
      void loadAudience();
    } finally {
      setSavingAudience(false);
    }
  };

  const selectTab = (tab) => {
    setActiveTab(tab);
    if (tab === 'notifications' && !notificationPreferencesLoaded()) loadNotificationPreferences();
    if (tab === 'sessions' && !sessionsLoaded()) loadSessions();
    if (tab === 'security' && !securityEventsLoaded()) loadSecurityEvents();
  };

  const handleNotificationPreferenceChange = async (key) => {
    if (!notificationPreferencesLoaded() || savingNotificationPreferences()) return;
    const nextPreferences = {
      ...notificationPreferences(),
      [key]: !notificationPreferences()[key],
    };
    setSavingNotificationPreferences(true);
    try {
      const saved = await api.updateNotificationPreferences(nextPreferences);
      setNotificationPreferences(normalizedNotificationPreferences(saved));
      showMessage('success', 'Preferințele de notificare au fost salvate.');
    } catch (requestError) {
      showMessage('error', 'Preferințele nu au putut fi salvate. Încearcă din nou.');
    } finally {
      setSavingNotificationPreferences(false);
    }
  };

  const handleSessionRevoke = async (session) => {
    if (session.current || revokingSession()) return;
    if (!window.confirm('Închizi această sesiune? Dispozitivul respectiv va trebui să se autentifice din nou.')) return;

    setRevokingSession(session.id);
    try {
      await api.revokeSession(session.id);
      setSessions((current) => current.filter((item) => item.id !== session.id));
      setSecurityEventsLoaded(false);
      showMessage('success', 'Sesiunea a fost închisă.');
    } catch (requestError) {
      showMessage('error', 'Sesiunea nu a putut fi închisă. Reîncarcă lista și încearcă din nou.');
    } finally {
      setRevokingSession('');
    }
  };

  const handleOtherSessionsRevoke = async () => {
    if (sessions().length <= 1 || revokingSession()) return;
    if (!window.confirm('Închizi toate celelalte sesiuni? Vei rămâne conectat numai aici.')) return;

    setRevokingSession('all');
    try {
      const result = await api.revokeOtherSessions();
      setSessions((current) => current.filter((session) => session.current));
      const revoked = Number(result.revoked) || 0;
      setSecurityEventsLoaded(false);
      showMessage('success', revoked === 1 ? 'Cealaltă sesiune a fost închisă.' : `${revoked} sesiuni au fost închise.`);
    } catch (requestError) {
      showMessage('error', 'Celelalte sesiuni nu au putut fi închise.');
    } finally {
      setRevokingSession('');
    }
  };

  const handleAvatarChange = (event) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      event.currentTarget.value = '';
      showMessage('error', 'Alege o imagine JPG, PNG sau WebP.');
      return;
    }
    if (file.size > MAX_AVATAR_SIZE) {
      event.currentTarget.value = '';
      showMessage('error', 'Avatarul nu poate depăși 5 MB.');
      return;
    }

    setAvatarFile(file);
    const reader = new FileReader();
    reader.onload = () => setAvatarPreview(reader.result);
    reader.onerror = () => showMessage('error', 'Imaginea nu a putut fi citită.');
    reader.readAsDataURL(file);
  };

  const handlePrivacyChange = async () => {
    if (updatingPrivacy()) return;
    const nextPrivate = !Boolean(props.profile?.is_private);
    const pendingCount = Number(props.profile?.pending_follow_requests_count || 0);
    if (!nextPrivate && pendingCount > 0
      && !window.confirm(`Treci profilul pe public? Cele ${pendingCount} cereri în așteptare vor fi acceptate automat.`)) return;

    setUpdatingPrivacy(true);
    try {
      const result = await api.updatePrivacy(nextPrivate);
      auth.setUser((current) => current ? { ...current, is_private: Boolean(result.is_private) } : current);
      await props.onUpdate?.();
      setSecurityEventsLoaded(false);
      const accepted = Number(result.accepted_requests || 0);
      showMessage(
        'success',
        nextPrivate
          ? 'Contul este acum privat. Numai urmăritorii acceptați îți pot vedea postările.'
          : `Contul este acum public.${accepted > 0 ? ` ${accepted} cereri au fost acceptate.` : ''}`,
      );
    } catch (requestError) {
      showMessage('error', 'Confidențialitatea contului nu a putut fi actualizată.');
    } finally {
      setUpdatingPrivacy(false);
    }
  };

  const clearAvatarSelection = () => {
    setAvatarFile(null);
    setAvatarPreview(null);
    if (avatarInput) avatarInput.value = '';
  };

  const handleAvatarUpload = async (event) => {
    event.preventDefault();
    if (!avatarFile() || uploadingAvatar()) return;

    setUploadingAvatar(true);
    try {
      await api.uploadAvatar(avatarFile());
      clearAvatarSelection();
      await auth.refresh();
      await props.onUpdate?.();
      showMessage('success', 'Avatarul a fost actualizat.');
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Avatarul nu a putut fi încărcat.', { 400: 'Imaginea nu poate fi procesată. Încearcă alt fișier JPG, PNG sau WebP.' }));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handlePasswordChange = async (event) => {
    event.preventDefault();
    if (newPassword() !== confirmPassword()) {
      showMessage('error', 'Parolele noi nu se potrivesc.');
      return;
    }
    const policyError = getPasswordPolicyError(newPassword());
    if (policyError) {
      showMessage('error', policyError);
      return;
    }
    if (oldPassword() === newPassword()) {
      showMessage('error', 'Parola nouă trebuie să fie diferită de cea actuală.');
      return;
    }

    setChangingPassword(true);
    try {
      await api.changePassword(oldPassword(), newPassword());
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSessionsLoaded(false);
      setSecurityEventsLoaded(false);
      showMessage('success', 'Parola a fost schimbată.');
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Parola nu a putut fi schimbată. Încearcă din nou.', { 400: PASSWORD_REJECTED, 401: 'Parola actuală nu este corectă.' }));
    } finally {
      setChangingPassword(false);
    }
  };

  const handleEmailChange = async (event) => {
    event.preventDefault();
    if (!newEmail().trim() || !emailPassword() || changingEmail()) return;

    setChangingEmail(true);
    try {
      await api.changeEmail(newEmail().trim(), emailPassword());
      setNewEmail('');
      setEmailPassword('');
      setSecurityEventsLoaded(false);
      showMessage('success', 'Am trimis confirmarea la noua adresă. Linkul este valabil 24 de ore.');
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Adresa nu a putut fi schimbată. Încearcă din nou.', { 400: 'Adresa introdusă nu este validă.', 401: 'Parola nu este corectă.', 409: 'Adresa nu poate fi folosită.', 503: 'Emailul de confirmare nu a putut fi trimis. Adresa a rămas neschimbată.' }));
    } finally {
      setChangingEmail(false);
    }
  };

  const handleDataExport = async (event) => {
    event.preventDefault();
    if (!exportPassword() || exportingData()) return;

    setExportingData(true);
    try {
      const exportData = await api.exportAccountData(exportPassword());
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const downloadUrl = URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      downloadLink.href = downloadUrl;
      downloadLink.download = `media-date-cont-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setSecurityEventsLoaded(false);
      showMessage('success', 'Copia datelor a fost generată și descărcată.');
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Copia datelor nu a putut fi generată. Încearcă din nou.', { 401: 'Parola introdusă nu este corectă.' }));
    } finally {
      setExportPassword('');
      setExportingData(false);
    }
  };

  const handleAccountDeletion = async (event) => {
    event.preventDefault();
    if (deleteConfirmation() !== 'STERGE CONTUL') {
      showMessage('error', 'Scrie exact STERGE CONTUL pentru a confirma.');
      return;
    }
    if (!deletePassword() || deletingAccount()) return;
    if (!window.confirm('Ștergi definitiv contul? Postările, mesajele, sesiunile și fișierele asociate nu vor mai putea fi recuperate.')) return;

    setDeletingAccount(true);
    try {
      await api.deleteAccount(deletePassword(), deleteConfirmation());
      auth.setUser(null);
      window.location.replace('/');
    } catch (requestError) {
      showMessage('error', errorText(requestError, 'Contul nu a putut fi șters. Datele au rămas neschimbate; încearcă din nou.', { 401: 'Parola introdusă nu este corectă.' }));
      setDeletePassword('');
      setDeletingAccount(false);
    }
  };

  return (
    <section class="settings-layout" aria-labelledby="account-settings-title">
      <header class="settings-heading">
        <div>
          <p class="sidebar-eyebrow">Contul tău</p>
          <h2 id="account-settings-title">Setări și securitate</h2>
          <p>Administrează identitatea, accesul și datele contului.</p>
        </div>
      </header>

      <div class="settings-grid">
        <div class="settings-nav surface" role="tablist" aria-label="Categorii de setări">
          <For each={SETTINGS_TABS}>{(tab) => (
            <button type="button" role="tab" aria-selected={activeTab() === tab.id} class={activeTab() === tab.id ? 'is-active' : ''} onClick={() => selectTab(tab.id)}>
              <Icon name={tab.icon} size={19} /><span><strong>{tab.label}</strong><small>{tab.hint}</small></span>
            </button>
          )}</For>
        </div>

        <div class="surface settings-panel">
          <Show when={message().text}>
            <div class={`alert ${message().type === 'error' ? 'alert-error' : 'alert-success'}`} role="status">{message().text}</div>
          </Show>

          <Show when={activeTab() === 'privacy'}>
            <div class="settings-section">
              <h3>Confidențialitatea profilului</h3>
              <p class="settings-description">Numele, avatarul și descrierea rămân vizibile pentru descoperirea profilului. Postările, imaginile, comentariile lor și listele de conexiuni respectă audiența aleasă.</p>

              <div class="privacy-control">
                <div class="privacy-control-copy">
                  <span class="privacy-control-icon" aria-hidden="true">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><rect x="5" y="10" width="14" height="11" rx="2" stroke="currentColor" stroke-width="1.8" /><path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="currentColor" stroke-width="1.8" /></svg>
                  </span>
                  <div>
                    <strong>Cont privat</strong>
                    <p>{props.profile?.is_private ? 'Cererile noi trebuie aprobate de tine.' : 'Oricine îți poate vedea postările și te poate urmări direct.'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  class={`privacy-switch ${props.profile?.is_private ? 'is-active' : ''}`}
                  role="switch"
                  aria-checked={Boolean(props.profile?.is_private)}
                  aria-label="Activează contul privat"
                  onClick={handlePrivacyChange}
                  disabled={updatingPrivacy()}
                >
                  <span />
                </button>
              </div>

              <Show when={props.profile?.is_private}>
                <div class="privacy-note">
                  <strong>{Number(props.profile?.pending_follow_requests_count || 0)} cereri în așteptare</strong>
                  <p>Urmăritorii existenți păstrează accesul. Blocarea unui cont îi elimină imediat și accesul, și cererea.</p>
                  <Show when={Number(props.profile?.pending_follow_requests_count || 0) > 0}>
                    <a href="/cereri" class="btn btn-secondary">Administrează cererile</a>
                  </Show>
                </div>
              </Show>

              <Show when={messagePolicy() !== null}>
                <div class="setting-row">
                  <div><label for="message-policy"><strong>Cine îți poate trimite mesaje</strong></label><p>Conversațiile existente rămân. Blocarea oprește mesajele oricând.</p></div>
                  <select id="message-policy" class="input" value={messagePolicy()} disabled={savingAudience()} onChange={(event) => { const value = event.currentTarget.value; void saveAudience(() => api.updateMessagePolicy(value), (result) => setMessagePolicy(result.message_policy)); }}>
                    <For each={MESSAGE_POLICIES}>{([value, label]) => <option value={value}>{label}</option>}</For>
                  </select>
                </div>
                <div class="setting-row">
                  <div><strong>Apari în motoarele de căutare</strong><p>{props.profile?.is_private ? 'Contul privat nu este indexat niciodată.' : 'Permite Google și altor motoare să afișeze profilul și postările tale publice. Este oprit implicit.'}</p></div>
                  <button type="button" class={`privacy-switch ${searchIndexing() ? 'is-active' : ''}`} role="switch" aria-checked={searchIndexing()} aria-label="Permite indexarea în motoarele de căutare" disabled={savingAudience() || props.profile?.is_private}
                    onClick={() => saveAudience(() => api.updateSearchIndexing(!searchIndexing()), (result) => setSearchIndexing(Boolean(result.search_indexing)))}><span /></button>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === 'notifications'}>
            <div class="settings-section">
              <h3>Preferințe de notificare</h3>
              <p class="settings-description">Alege evenimentele sociale care apar în inbox și în contorul din navigare.</p>

              <Show
                when={!loadingNotificationPreferences()}
                fallback={<div class="sessions-loading" role="status"><span class="spinner" aria-hidden="true" /> Se încarcă preferințele…</div>}
              >
                <Show
                  when={notificationPreferencesLoaded()}
                  fallback={(
                    <div class="notification-preferences-unavailable">
                      <p>Setările nu sunt disponibile momentan. Nu am modificat nicio preferință.</p>
                      <button type="button" class="btn btn-secondary" onClick={loadNotificationPreferences}>Încearcă din nou</button>
                    </div>
                  )}
                >
                  <div class="notification-preferences-list" aria-busy={savingNotificationPreferences()}>
                    <For each={NOTIFICATION_PREFERENCE_OPTIONS}>
                      {(option) => (
                        <div class="notification-preference-row">
                          <div class="notification-preference-copy">
                            <strong>{option.label}</strong>
                            <p>{option.description}</p>
                          </div>
                          <button
                            type="button"
                            class={`privacy-switch ${notificationPreferences()[option.key] ? 'is-active' : ''}`}
                            role="switch"
                            aria-checked={notificationPreferences()[option.key]}
                            aria-label={`${option.label}: ${notificationPreferences()[option.key] ? 'activată' : 'dezactivată'}`}
                            onClick={() => handleNotificationPreferenceChange(option.key)}
                            disabled={savingNotificationPreferences()}
                          >
                            <span />
                          </button>
                        </div>
                      )}
                    </For>
                  </div>
                  <p class="notification-preferences-note">Schimbările se aplică evenimentelor viitoare. Notificările existente rămân în istoric până le ștergi.</p>
                </Show>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === 'avatar'}>
            <div class="settings-section">
              <h3>Schimbă avatarul</h3>
              <p class="settings-description">Folosește o imagine clară, pătrată, de maximum 5 MB.</p>
              <form class="settings-form" onSubmit={handleAvatarUpload}>
                <div class="avatar-editor">
                  <Show
                    when={avatarPreview() || auth.user()?.avatar_url}
                    fallback={<span class="settings-avatar avatar-fallback">{auth.user()?.username?.charAt(0).toUpperCase()}</span>}
                  >
                    <img class="settings-avatar avatar" src={avatarPreview() || getImageUrl(auth.user()?.avatar_url)} alt="Previzualizarea avatarului" />
                  </Show>
                  <div class="avatar-editor-copy">
                    <input ref={avatarInput} id="avatar-upload" class="sr-only" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={handleAvatarChange} />
                    <label for="avatar-upload" class="btn btn-secondary">{avatarFile() ? 'Alege altă imagine' : 'Alege o imagine'}</label>
                    <p>JPG, PNG sau WebP. Maximum 5 MB.</p>
                  </div>
                </div>
                <Show when={avatarFile()}>
                  <div class="settings-actions">
                    <button type="button" class="btn btn-secondary" onClick={clearAvatarSelection} disabled={uploadingAvatar()}>Anulează</button>
                    <button type="submit" class="btn btn-primary" disabled={uploadingAvatar()}>{uploadingAvatar() ? 'Se încarcă…' : 'Actualizează avatarul'}</button>
                  </div>
                </Show>
              </form>
            </div>
          </Show>

          <Show when={activeTab() === 'password'}>
            <div class="settings-section">
              <h3>Schimbă parola</h3>
              <p class="settings-description">{PASSWORD_HINT}</p>
              <form class="settings-form" onSubmit={handlePasswordChange}>
                <div>
                  <label class="field-label" for="current-password">Parola actuală</label>
                  <input id="current-password" class="input" type="password" value={oldPassword()} onInput={(event) => setOldPassword(event.currentTarget.value)} autocomplete="current-password" required />
                </div>
                <div>
                  <label class="field-label" for="new-password">Parola nouă</label>
                  <input id="new-password" class="input" type="password" value={newPassword()} onInput={(event) => setNewPassword(event.currentTarget.value)} autocomplete="new-password" minlength="12" maxlength="72" required />
                </div>
                <div>
                  <label class="field-label" for="confirm-password">Confirmă parola nouă</label>
                  <input id="confirm-password" class="input" type="password" value={confirmPassword()} onInput={(event) => setConfirmPassword(event.currentTarget.value)} autocomplete="new-password" minlength="12" maxlength="72" required />
                </div>
                <div class="settings-actions"><button type="submit" class="btn btn-primary" disabled={changingPassword()}>{changingPassword() ? 'Se actualizează…' : 'Schimbă parola'}</button></div>
              </form>
            </div>
          </Show>

          <Show when={activeTab() === 'two-factor'}><TwoFactorPanel onChange={() => { setSecurityEventsLoaded(false); setSessionsLoaded(false); }} /></Show>

          <Show when={activeTab() === 'email'}>
            <div class="settings-section">
              <h3>Schimbă adresa de email</h3>
              <p class="settings-description">Noua adresă devine activă numai după confirmarea linkului primit prin email.</p>
              <form class="settings-form" onSubmit={handleEmailChange}>
                <div>
                  <label class="field-label" for="new-email">Noua adresă</label>
                  <input id="new-email" class="input" type="email" value={newEmail()} onInput={(event) => setNewEmail(event.currentTarget.value)} autocomplete="email" maxlength="190" placeholder="nume@exemplu.ro" required />
                </div>
                <div>
                  <label class="field-label" for="email-password">Confirmă cu parola</label>
                  <input id="email-password" class="input" type="password" value={emailPassword()} onInput={(event) => setEmailPassword(event.currentTarget.value)} autocomplete="current-password" required />
                </div>
                <div class="settings-actions"><button type="submit" class="btn btn-primary" disabled={changingEmail()}>{changingEmail() ? 'Se trimite…' : 'Trimite confirmarea'}</button></div>
              </form>
            </div>
          </Show>

          <Show when={activeTab() === 'sessions'}>
            <div class="settings-section">
              <h3>Sesiuni active</h3>
              <p class="settings-description">Poți avea cel mult 20 de sesiuni. Fiecare expiră după 24 de ore de inactivitate sau cel târziu după șapte zile. Nu stocăm adresa IP sau modelul dispozitivului.</p>

              <div class="sessions-toolbar">
                <span>{sessions().length} {sessions().length === 1 ? 'sesiune activă' : 'sesiuni active'}</span>
                <button type="button" class="btn btn-danger-ghost" onClick={handleOtherSessionsRevoke} disabled={loadingSessions() || sessions().length <= 1 || Boolean(revokingSession())}>
                  {revokingSession() === 'all' ? 'Se închid…' : 'Închide celelalte sesiuni'}
                </button>
              </div>

              <Show
                when={!loadingSessions()}
                fallback={<div class="sessions-loading" role="status"><span class="spinner" aria-hidden="true" /> Se încarcă sesiunile…</div>}
              >
                <div class="sessions-list">
                  <For each={sessions()}>
                    {(session) => (
                      <article class={`session-item ${session.current ? 'is-current' : ''}`}>
                        <span class="session-icon" aria-hidden="true"><svg width="21" height="21" viewBox="0 0 24 24" fill="none"><rect x="4" y="3" width="16" height="18" rx="3" stroke="currentColor" stroke-width="1.8" /><path d="M9 17h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg></span>
                        <div class="session-copy">
                          <div class="session-title-row">
                            <strong>{session.current ? 'Sesiunea curentă' : 'Sesiune activă'}</strong>
                            <Show when={session.current}><span class="session-badge">Acest dispozitiv</span></Show>
                          </div>
                          <p>Activitate: <time datetime={session.last_seen_at}>{formatDate(session.last_seen_at)}</time></p>
                          <p>Creată: <time datetime={session.created_at}>{formatDate(session.created_at)}</time> · Expiră: <time datetime={session.expires_at}>{formatDate(session.expires_at)}</time></p>
                        </div>
                        <Show when={!session.current}>
                          <button type="button" class="btn btn-danger-ghost session-revoke" onClick={() => handleSessionRevoke(session)} disabled={Boolean(revokingSession())}>
                            {revokingSession() === session.id ? 'Se închide…' : 'Închide'}
                          </button>
                        </Show>
                      </article>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === 'security'}>
            <div class="settings-section">
              <h3>Activitate de securitate</h3>
              <p class="settings-description">Acțiunile importante ale contului, fără adresă IP, model de dispozitiv sau alte date de localizare.</p>

              <div class="security-events-toolbar">
                <span>Istoric păstrat maximum {securityEventRetentionDays()} de zile</span>
                <button type="button" class="btn btn-secondary" onClick={loadSecurityEvents} disabled={loadingSecurityEvents()}>
                  {loadingSecurityEvents() ? 'Se actualizează…' : 'Actualizează'}
                </button>
              </div>

              <Show
                when={!loadingSecurityEvents()}
                fallback={<div class="sessions-loading" role="status"><span class="spinner" aria-hidden="true" /> Se încarcă activitatea…</div>}
              >
                <Show
                  when={securityEvents().length > 0}
                  fallback={<div class="security-events-empty"><strong>Nicio activitate înregistrată încă</strong><p>Evenimentele noi vor apărea aici după autentificări și schimbări de securitate.</p></div>}
                >
                  <ol class="security-events-list">
                    <For each={securityEvents()}>
                      {(event) => {
                        const copy = securityEventCopy(event.event_type);
                        return (
                          <li class="security-event-item">
                            <span class="security-event-marker" aria-hidden="true"><span /></span>
                            <div>
                              <strong>{copy[0]}</strong>
                              <p>{copy[1]}</p>
                              <time datetime={event.occurred_at}>{formatDate(event.occurred_at)}</time>
                            </div>
                          </li>
                        );
                      }}
                    </For>
                  </ol>
                </Show>
              </Show>
            </div>
          </Show>

          <Show when={activeTab() === 'data'}>
            <div class="settings-section">
              <h3>Datele și contul tău</h3>
              <p class="settings-description">Descarcă o copie structurată a datelor sau șterge definitiv contul. Ambele acțiuni cer parola actuală.</p>

              <div class="account-data-controls">
                <article class="account-data-card">
                  <div class="account-data-card-heading">
                    <span class="account-data-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 20h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
                    <div><h4>Descarcă datele</h4><p>Primești un fișier JSON cu profilul, conținutul, interacțiunile, mesajele, sesiunile și activitatea contului. Parolele și tokenurile nu sunt incluse.</p></div>
                  </div>
                  <form class="settings-form account-data-form" onSubmit={handleDataExport}>
                    <div>
                      <label class="field-label" for="export-account-password">Confirmă cu parola</label>
                      <input id="export-account-password" class="input" type="password" value={exportPassword()} onInput={(event) => setExportPassword(event.currentTarget.value)} autocomplete="current-password" aria-describedby="export-account-note" required />
                      <p id="export-account-note" class="field-note">Fișierul poate conține informații private. Păstrează-l într-un loc sigur.</p>
                    </div>
                    <div class="settings-actions"><button type="submit" class="btn btn-primary" disabled={exportingData()}>{exportingData() ? 'Se pregătește…' : 'Descarcă copia datelor'}</button></div>
                  </form>
                </article>

                <article class="account-data-card danger-zone">
                  <div class="account-data-card-heading">
                    <span class="account-data-icon danger" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M4 7h16m-10 4v6m4-6v6M9 7l1-3h4l1 3m3 0-1 14H7L6 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
                    <div><h4>Șterge definitiv contul</h4><p>Profilul, postările, comentariile, aprecierile, salvările, mesajele, sesiunile și fișierele asociate vor fi eliminate. Acțiunea nu poate fi anulată.</p></div>
                  </div>
                  <form class="settings-form account-data-form" onSubmit={handleAccountDeletion}>
                    <div>
                      <label class="field-label" for="delete-account-password">Parola actuală</label>
                      <input id="delete-account-password" class="input" type="password" value={deletePassword()} onInput={(event) => setDeletePassword(event.currentTarget.value)} autocomplete="current-password" required />
                    </div>
                    <div>
                      <label class="field-label" for="delete-account-confirmation">Scrie <code>STERGE CONTUL</code></label>
                      <input id="delete-account-confirmation" class="input confirmation-input" type="text" value={deleteConfirmation()} onInput={(event) => setDeleteConfirmation(event.currentTarget.value)} autocomplete="off" autocapitalize="characters" spellcheck={false} required />
                    </div>
                    <div class="settings-actions"><button type="submit" class="btn btn-danger" disabled={deletingAccount() || deleteConfirmation() !== 'STERGE CONTUL'}>{deletingAccount() ? 'Se șterge…' : 'Șterge definitiv contul'}</button></div>
                  </form>
                </article>
              </div>
            </div>
          </Show>
        </div>
      </div>
    </section>
  );
}

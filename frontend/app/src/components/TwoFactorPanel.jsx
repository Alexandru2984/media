import { createSignal, For, onMount, Show } from 'solid-js';
import { api } from '../api';
import { errorText } from '../utils/errors';
import { countLabel } from '../utils/people';

const CODE_ERRORS = {
  401: 'Parola nu este corectă.',
  422: 'Codul nu este corect sau a fost deja folosit. Așteaptă codul următor.',
  429: 'Prea multe încercări. Așteaptă câteva minute.',
};

function RecoveryCodes(props) {
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.codes.join('\n'));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div class="recovery-codes">
      <h4>Codurile tale de rezervă</h4>
      <p class="settings-description">Păstrează-le într-un loc sigur. Fiecare funcționează o singură dată, dacă pierzi telefonul. Nu le mai putem afișa.</p>
      <ul><For each={props.codes}>{(code) => <li><code>{code}</code></li>}</For></ul>
      <div class="settings-actions">
        <button type="button" class="btn btn-secondary" onClick={copy}>{copied() ? 'Copiate' : 'Copiază codurile'}</button>
        <button type="button" class="btn btn-primary" onClick={() => props.onDone()}>Le-am salvat</button>
      </div>
    </div>
  );
}

export default function TwoFactorPanel(props) {
  const [state, setState] = createSignal(null);
  const [setup, setSetup] = createSignal(null);
  const [codes, setCodes] = createSignal(null);
  const [password, setPassword] = createSignal('');
  const [code, setCode] = createSignal('');
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal('');

  const load = async () => {
    setError('');
    try {
      setState(await api.getTwoFactor());
    } catch (requestError) {
      setError(errorText(requestError, 'Starea verificării în doi pași nu a putut fi citită.'));
    }
  };
  onMount(load);

  const run = async (operation) => {
    if (pending()) return;
    setPending(true);
    setError('');
    try {
      await operation();
      setPassword('');
      setCode('');
    } catch (requestError) {
      setCode('');
      setError(errorText(requestError, 'Acțiunea nu a reușit. Încearcă din nou.', CODE_ERRORS));
    } finally {
      setPending(false);
    }
  };
  const begin = (event) => { event.preventDefault(); return run(async () => setSetup(await api.beginTwoFactor(password()))); };
  const enable = (event) => { event.preventDefault(); return run(async () => {
    const result = await api.enableTwoFactor(code().trim());
    setSetup(null);
    setCodes(result.recovery_codes);
    await load();
    props.onChange?.();
  }); };
  const renew = () => run(async () => {
    const result = await api.renewRecoveryCodes(password(), code().trim());
    setCodes(result.recovery_codes);
    await load();
    props.onChange?.();
  });
  const disable = () => {
    if (!window.confirm('Oprești verificarea în doi pași? Contul va fi protejat doar de parolă.')) return;
    return run(async () => {
      await api.disableTwoFactor(password(), code().trim());
      await load();
      props.onChange?.();
    });
  };

  const passwordField = () => (
    <div>
      <label class="field-label" for="two-factor-password">Parola actuală</label>
      <input id="two-factor-password" class="input" type="password" autocomplete="current-password" value={password()} onInput={(event) => setPassword(event.currentTarget.value)} required />
    </div>
  );
  const codeField = (hint) => (
    <div>
      <label class="field-label" for="two-factor-code">Cod de verificare</label>
      <input id="two-factor-code" class="input one-time-code" autocomplete="one-time-code" autocapitalize="none" spellcheck={false} maxlength="32" value={code()} onInput={(event) => setCode(event.currentTarget.value)} required />
      <p class="password-hint">{hint}</p>
    </div>
  );

  return (
    <div class="settings-section">
      <h3>Verificare în doi pași</h3>
      <p class="settings-description">La conectare îți cerem și un cod de 6 cifre din telefon. Cine îți află parola tot nu poate intra în cont.</p>
      <Show when={error()}><p class="alert alert-error" role="alert">{error()} <Show when={!state()}><button type="button" class="text-link" onClick={load}>Reîncearcă</button></Show></p></Show>
      <Show when={codes()}>{(list) => <RecoveryCodes codes={list()} onDone={() => setCodes(null)} />}</Show>
      <Show when={state() && !codes()}>
        <Show when={state().enabled} fallback={
          <Show when={state().available} fallback={<p class="privacy-note">Verificarea în doi pași nu este activată încă pe acest server.</p>}>
            <Show when={setup()} fallback={
              <form class="settings-form" onSubmit={begin}>
                <p class="settings-description">Ai nevoie de o aplicație de autentificare: Google Authenticator, Aegis, 1Password sau alta similară.</p>
                {passwordField()}
                <div class="settings-actions"><button type="submit" class="btn btn-primary" disabled={pending() || !password()}>{pending() ? 'Se pregătește…' : 'Începe configurarea'}</button></div>
              </form>
            }>
              <form class="settings-form" onSubmit={enable}>
                <ol class="two-factor-steps">
                  <li>Scanează codul din aplicație.
                    <svg class="two-factor-qr" viewBox={`-4 -4 ${setup().qr.size + 8} ${setup().qr.size + 8}`} role="img" aria-label="Cod QR pentru aplicația de autentificare" shape-rendering="crispEdges">
                      <rect x="-4" y="-4" width={setup().qr.size + 8} height={setup().qr.size + 8} fill="#fff" /><path d={setup().qr.path} fill="#000" />
                    </svg>
                  </li>
                  <li>Nu poți scana? <a class="text-link" href={setup().uri}>Deschide aplicația</a> sau introdu cheia: <code class="two-factor-secret">{setup().secret.match(/.{1,4}/g).join(' ')}</code></li>
                </ol>
                {codeField('Scrie codul afișat acum de aplicație.')}
                <div class="settings-actions">
                  <button type="button" class="btn btn-secondary" onClick={() => { setSetup(null); setCode(''); setError(''); }} disabled={pending()}>Renunță</button>
                  <button type="submit" class="btn btn-primary" disabled={pending() || !code().trim()}>{pending() ? 'Se verifică…' : 'Activează'}</button>
                </div>
              </form>
            </Show>
          </Show>
        }>
          <p class="alert alert-success">Verificarea în doi pași este activă. Mai ai {countLabel(state().recovery_codes_left, 'cod de rezervă', 'coduri de rezervă')}.</p>
          <form class="settings-form" onSubmit={(event) => { event.preventDefault(); void renew(); }}>
            {passwordField()}
            {codeField('Codul din aplicație sau un cod de rezervă.')}
            <div class="settings-actions">
              <button type="button" class="btn btn-danger-ghost" onClick={disable} disabled={pending() || !password() || !code().trim()}>Oprește verificarea</button>
              <button type="submit" class="btn btn-primary" disabled={pending() || !password() || !code().trim()}>Generează coduri noi</button>
            </div>
          </form>
        </Show>
      </Show>
    </div>
  );
}

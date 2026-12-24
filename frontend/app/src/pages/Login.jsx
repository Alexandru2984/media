import { A, useNavigate, useSearchParams } from '@solidjs/router';
import { createSignal, Show } from 'solid-js';
import { useAuth } from '../AuthContext';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import { errorText } from '../utils/errors';
import { safeReturnPath } from '../utils/urls';
import './Auth.css';

function SubmitSpinner() {
  return (
    <svg class="spinner" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity=".25" stroke-width="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
    </svg>
  );
}

export default function Login() {
  const [email, setEmail] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [needsCode, setNeedsCode] = createSignal(false);
  const [code, setCode] = createSignal('');
  const [error, setError] = createSignal('');
  const [submitting, setSubmitting] = createSignal(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const auth = useAuth();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const user = await auth.login(email().trim(), password(), needsCode() ? code().trim() : undefined);
      if (!user) {
        setNeedsCode(true);
        return;
      }
      navigate(safeReturnPath(searchParams.next), { replace: true });
    } catch (requestError) {
      setCode('');
      setError(errorText(requestError, 'Conectarea nu a reușit. Încearcă din nou.', {
        400: 'Datele de conectare nu sunt corecte. Verifică emailul și parola.',
        401: 'Datele de conectare nu sunt corecte. Verifică emailul și parola.',
        422: 'Codul nu este corect sau a fost deja folosit. Așteaptă codul următor.',
        429: 'Prea multe încercări. Contul acceptă din nou conectarea peste câteva minute.',
      }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageMeta title="Conectare — Media" description="Conectează-te în contul tău Media." canonicalPath="/login" noIndex />
      <Navbar />
      <main class="auth-page">
        <div class="auth-layout app-container">
          <section class="auth-intro" aria-labelledby="login-intro-title">
            <div class="eyebrow">Bine ai revenit</div>
            <h2 id="login-intro-title">Conversațiile tale continuă aici.</h2>
            <p>Intră în cont pentru a vedea cele mai noi postări, a răspunde comunității și a publica următoarea ta idee.</p>
          </section>

          <section class="surface auth-card" aria-labelledby="login-title">
            <header class="auth-card-header">
              <h1 id="login-title">Conectare</h1>
              <p>{needsCode() ? 'Contul tău este protejat cu verificare în doi pași.' : 'Folosește adresa de email asociată contului tău.'}</p>
            </header>

            <Show when={error()}>
              <div class="alert alert-error" role="alert" style={{ 'margin-bottom': '18px' }}>{error()}</div>
            </Show>

            <form class="auth-form" onSubmit={handleSubmit}>
              <Show when={!needsCode()} fallback={
                <>
                  <div>
                    <label class="field-label" for="login-code">Cod de verificare</label>
                    <input id="login-code" class="input one-time-code" value={code()} onInput={(event) => setCode(event.currentTarget.value)} autocomplete="one-time-code" autocapitalize="none" spellcheck={false} maxlength="32" ref={(element) => queueMicrotask(() => element.focus())} required />
                    <p class="password-hint">Codul de 6 cifre din aplicația de autentificare sau unul dintre codurile de rezervă.</p>
                  </div>
                  <div class="auth-row"><button type="button" class="text-link" onClick={() => { setNeedsCode(false); setCode(''); setPassword(''); setError(''); }}>Folosește alt cont</button></div>
                </>
              }>
              <div>
                <label class="field-label" for="login-email">Adresă de email</label>
                <input
                  id="login-email"
                  class="input"
                  type="email"
                  value={email()}
                  onInput={(event) => setEmail(event.currentTarget.value)}
                  autocomplete="email"
                  inputmode="email"
                  placeholder="nume@exemplu.ro"
                  required
                />
              </div>

              <div>
                <label class="field-label" for="login-password">Parolă</label>
                <input
                  id="login-password"
                  class="input"
                  type="password"
                  value={password()}
                  onInput={(event) => setPassword(event.currentTarget.value)}
                  autocomplete="current-password"
                  placeholder="Parola ta"
                  required
                />
              </div>

              <div class="auth-row">
                <A href="/forgot-password" class="text-link">Ai uitat parola?</A>
              </div>
              </Show>

              <button type="submit" class="btn btn-primary" disabled={submitting()}>
                <Show when={submitting()} fallback="Intră în cont">
                  <SubmitSpinner /> Se conectează…
                </Show>
              </button>
            </form>

            <p class="auth-footer">
              Nu ai cont? <A href="/register" class="text-link">Creează unul gratuit</A>
            </p>
          </section>
        </div>
      </main>
    </>
  );
}

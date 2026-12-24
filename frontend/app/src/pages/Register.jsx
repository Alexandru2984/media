import { A, useNavigate } from '@solidjs/router';
import { createSignal, Show } from 'solid-js';
import { useAuth } from '../AuthContext';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import { errorText } from '../utils/errors';
import { getPasswordPolicyError, PASSWORD_HINT } from '../utils/passwords';
import './Auth.css';

export default function Register() {
  const [username, setUsername] = createSignal('');
  const [email, setEmail] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [bio, setBio] = createSignal('');
  const [error, setError] = createSignal('');
  const [submitting, setSubmitting] = createSignal(false);
  const navigate = useNavigate();
  const auth = useAuth();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    const passwordError = getPasswordPolicyError(password());
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setSubmitting(true);
    try {
      await auth.register(username().trim(), email().trim(), password(), bio().trim());
      navigate('/');
    } catch (requestError) {
      setError(errorText(requestError, 'Contul nu a putut fi creat. Încearcă din nou.', {
        400: 'Verifică datele: numele poate fi rezervat, iar parola nu poate conține numele, emailul sau cuvinte comune.',
        409: 'Emailul sau numele de utilizator este deja folosit.',
      }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageMeta title="Creează un cont — Media" description="Creează gratuit un profil Media și intră în comunitate." canonicalPath="/register" noIndex />
      <Navbar />
      <main class="auth-page">
        <div class="auth-layout app-container">
          <section class="auth-intro" aria-labelledby="register-intro-title">
            <div class="eyebrow">Intră în comunitate</div>
            <h2 id="register-intro-title">Un loc simplu pentru idei bune.</h2>
            <p>Creează-ți profilul, publică momentele importante și descoperă ce au de spus oamenii din jurul tău.</p>
          </section>

          <section class="surface auth-card" aria-labelledby="register-title">
            <header class="auth-card-header">
              <h1 id="register-title">Creează un cont</h1>
              <p>Durează mai puțin de un minut.</p>
            </header>

            <Show when={error()}>
              <div class="alert alert-error" role="alert" style={{ 'margin-bottom': '18px' }}>{error()}</div>
            </Show>

            <form class="auth-form" onSubmit={handleSubmit}>
              <div>
                <label class="field-label" for="register-username">Nume de utilizator</label>
                <input
                  id="register-username"
                  class="input"
                  type="text"
                  value={username()}
                  onInput={(event) => setUsername(event.currentTarget.value)}
                  autocomplete="username"
                  placeholder="nume.prenume"
                  autocapitalize="none"
                  spellcheck={false}
                  minlength="3"
                  maxlength="32"
                  pattern="[A-Za-z0-9_.]{3,32}"
                  title="3–32 de litere fără diacritice, cifre, punct sau liniuță jos"
                  aria-describedby="register-username-hint"
                  required
                />
                <p class="password-hint" id="register-username-hint">3–32 de litere fără diacritice, cifre, „.” sau „_”. Numele afișat îl alegi apoi din profil.</p>
              </div>

              <div>
                <label class="field-label" for="register-email">Adresă de email</label>
                <input
                  id="register-email"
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
                <label class="field-label" for="register-password">Parolă</label>
                <input
                  id="register-password"
                  class="input"
                  type="password"
                  value={password()}
                  onInput={(event) => setPassword(event.currentTarget.value)}
                  autocomplete="new-password"
                  placeholder="Alege o parolă"
                  minlength="12"
                  maxlength="72"
                  required
                />
                <p class="password-hint">{PASSWORD_HINT}</p>
              </div>

              <div>
                <label class="field-label" for="register-bio">Despre tine <span style={{ 'font-weight': '500' }}>(opțional)</span></label>
                <textarea
                  id="register-bio"
                  class="textarea"
                  value={bio()}
                  onInput={(event) => setBio(event.currentTarget.value)}
                  rows="3"
                  maxlength="240"
                  placeholder="Câteva cuvinte despre tine…"
                />
              </div>

              <button type="submit" class="btn btn-primary" disabled={submitting()}>
                <Show
                  when={submitting()}
                  fallback="Creează contul"
                >
                  <svg class="spinner" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity=".25" stroke-width="3" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
                  </svg>
                  Se creează…
                </Show>
              </button>
            </form>

            <p class="auth-footer">
              Ai deja cont? <A href="/login" class="text-link">Conectează-te</A>
            </p>
          </section>
        </div>
      </main>
    </>
  );
}

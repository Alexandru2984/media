import { A } from '@solidjs/router';
import { Show } from 'solid-js';
import { useAuth } from '../AuthContext';
import { fullDate } from '../utils/dates';
import Icon from './Icon';

export default function AccountBanner() {
  const auth = useAuth();
  const suspended = () => {
    const until = auth.user()?.suspended_until;
    return until && new Date(until) > new Date() ? until : null;
  };
  return (
    <Show when={suspended() || auth.user()?.unseen_notices > 0}>
      <aside class="account-banner" role="status">
        <div class="app-container">
          <Icon name="warning" size={19} />
          <p>{suspended()
            ? `Contul tău este restricționat până la ${fullDate(suspended())}. Poți citi, exporta datele și contesta decizia, dar nu poți publica.`
            : 'Ai primit o decizie de moderare despre contul tău.'}</p>
          <A href="/siguranta?sectiune=decizii" class="text-link">Vezi detaliile</A>
        </div>
      </aside>
    </Show>
  );
}

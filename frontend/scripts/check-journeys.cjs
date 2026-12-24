// Member journeys in a real browser against the real API with demo data:
//   python3 backend/tests/stack.py --serve 8099 --origin http://127.0.0.1:4173 --seed
//   npm run build && npx vite preview --host 127.0.0.1 --port 4173
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { chromium } = require(process.env.MEDIA_PLAYWRIGHT_MODULE || 'playwright');

const base = process.env.MEDIA_PREVIEW_URL || 'http://127.0.0.1:4173';
const PASSWORD = 'Fraza lunga de test 2026';
const only = process.argv.slice(2);
const stamp = Date.now().toString(36);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC', 'base64');

function totp(secret, step) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secret].map((character) => alphabet.indexOf(character).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', key).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.MEDIA_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  const problems = [];
  const contexts = [];

  async function visitor(name, options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', ...options });
    contexts.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (error) => problems.push(`${name}: ${error.message}`));
    page.on('dialog', (dialog) => dialog.accept());
    return page;
  }
  async function member(username, options) {
    const page = await visitor(username, options);
    const response = await page.context().request.post(`${base}/api/auth/login`, { headers: { Origin: base }, data: { email: `${username}@example.invalid`, password: PASSWORD } });
    assert.equal(response.status(), 200, `sign-in for ${username}`);
    return page;
  }
  async function newMember(name) {
    const page = await visitor(name);
    const response = await page.context().request.post(`${base}/api/auth/register`, { headers: { Origin: base }, data: { username: name, email: `${name}@example.invalid`, password: PASSWORD } });
    assert.equal(response.status(), 200, `registration of ${name}`);
    return page;
  }
  const card = (page, text) => page.locator('.post-card').filter({ hasText: text }).first();
  const noOverflow = async (page, label) => {
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(extra, 0, `${label} scrolls sideways by ${extra}px`);
  };

  const journeys = {
    async register() {
      const page = await visitor('register');
      await page.goto(`${base}/register`);
      const name = `nou_${stamp}`;
      await page.getByLabel('Nume de utilizator').fill(name);
      await page.getByLabel('Adresă de email').fill(`${name}@example.invalid`);
      await page.locator('#register-password').fill('aaaaaaaaaaaa');
      await page.getByRole('button', { name: 'Creează contul' }).click();
      await page.getByText('caractere diferite').waitFor();
      await page.locator('#register-password').fill(`${name} ${name}`);
      await page.getByRole('button', { name: 'Creează contul' }).click();
      await page.getByText('Verifică datele').waitFor();
      await page.locator('#register-password').fill('trei pisici pe acoperis');
      await page.getByRole('button', { name: 'Creează contul' }).click();
      await page.getByRole('button', { name: 'Pentru toți' }).waitFor();
      await page.getByRole('button', { name: 'Contul meu' }).click();
      await page.getByRole('menuitem', { name: 'Deconectare' }).click();
      await page.getByRole('link', { name: 'Conectare' }).first().waitFor();
      await page.goto(`${base}/mesaje`);
      await page.waitForURL(/\/login\?next=%2Fmesaje/);
      await page.getByLabel('Adresă de email').fill(`${name}@example.invalid`);
      await page.locator('#login-password').fill('gresita gresita 1');
      await page.getByRole('button', { name: 'Intră în cont' }).click();
      await page.getByText('Datele de conectare nu sunt corecte').waitFor();
      await page.locator('#login-password').fill('trei pisici pe acoperis');
      await page.getByRole('button', { name: 'Intră în cont' }).click();
      await page.waitForURL(/\/mesaje$/);
      await page.getByText('Nu ai conversații încă').waitFor();
    },

    async publishing() {
      const page = await member('ioana.citeste');
      await page.goto(base);
      const editor = page.locator('#new-post-content');
      const text = `Jurnal ${stamp} cu @mara`;
      await editor.click();
      await editor.pressSequentially(text);
      await page.getByRole('option', { name: /mara\.ionescu/ }).waitFor();
      await editor.press('Enter');
      assert.match(await editor.inputValue(), /@mara\.ionescu $/, 'mention completed from the list');
      await editor.pressSequentially('#jurnal');
      await page.locator('#new-post-image').setInputFiles({ name: 'cadru.png', mimeType: 'image/png', buffer: png });
      await page.getByLabel(/descriere/i).first().fill('Un cadru de test');
      await page.locator('.composer').getByRole('button', { name: 'Publică', exact: true }).click();
      const mine = card(page, `Jurnal ${stamp}`);
      await mine.locator('img.post-media').waitFor();
      assert.equal(await editor.inputValue(), '', 'composer cleared');
      assert.equal(await mine.getByRole('link', { name: '@mara.ionescu' }).getAttribute('href'), '/u/mara.ionescu');

      await mine.getByRole('button', { name: 'Opțiuni postare' }).click();
      await page.getByRole('menuitem', { name: 'Editează' }).click();
      await page.locator('.post-editor textarea').first().fill(`Jurnal ${stamp} corectat`);
      await page.locator('.post-editor').getByRole('button', { name: 'Salvează', exact: true }).click();
      await mine.getByText('editat').first().waitFor();
      await mine.getByRole('button', { name: 'Opțiuni postare' }).click();
      await page.getByRole('menuitem', { name: 'Șterge' }).click();
      await mine.waitFor({ state: 'detached' });
    },

    async poll() {
      const page = await member('radu_sunet');
      const voter = await member('elena_gust');
      await page.goto(base);
      await page.locator('#new-post-content').fill(`Sondaj ${stamp}`);
      await page.getByRole('button', { name: /sondaj/i }).first().click();
      await page.getByLabel(/Opțiunea 1|Varianta 1/).fill('Vinil');
      await page.getByLabel(/Opțiunea 2|Varianta 2/).fill('Digital');
      await page.locator('.composer').getByRole('button', { name: 'Publică', exact: true }).click();
      await card(page, `Sondaj ${stamp}`).getByText('Vinil').waitFor();
      await voter.goto(base);
      const question = card(voter, `Sondaj ${stamp}`);
      await question.getByRole('button', { name: 'Vinil' }).click();
      await question.getByText('100%').waitFor();
      await question.getByText('1 vot', { exact: false }).waitFor();
    },

    async conversation() {
      const author = await member('vlad.munte');
      const reader = await member('elena_gust');
      const created = await author.context().request.post(`${base}/api/posts`, { headers: { Origin: base }, data: { content: `Discuție ${stamp}` } });
      const { id } = await created.json();
      await reader.goto(`${base}/post/${id}`);
      const post = card(reader, `Discuție ${stamp}`);
      await post.getByRole('button', { name: /^Apreciază/ }).click();
      await post.locator('.post-action.is-liked').waitFor();
      await post.getByRole('button', { name: 'Alege o reacție' }).click();
      await reader.locator('.reaction-panel button').nth(2).click();
      await post.locator('.post-reaction-mine').waitFor();
      await reader.locator('.comment-form textarea').first().fill(`Primul ${stamp}`);
      await reader.locator('.comment-form').first().getByRole('button', { name: 'Trimite' }).click();
      const comment = reader.locator('.comment').filter({ hasText: `Primul ${stamp}` }).first();
      await comment.waitFor();

      // The author answers from the notification, in the thread.
      await author.goto(`${base}/notificari`);
      await author.locator('.notification-card').filter({ hasText: `Primul ${stamp}` }).getByRole('link', { name: 'Vezi' }).click();
      await author.waitForURL(/#comentariu-/);
      const highlighted = author.locator('.comment.is-highlighted');
      await highlighted.waitFor();
      await highlighted.getByRole('button', { name: /Răspunde/ }).click();
      await author.locator('.comment-replies textarea, .comment textarea').first().fill(`Răspuns ${stamp}`);
      await author.locator('.comment .comment-form').getByRole('button', { name: /Trimite|Răspunde/ }).last().click();
      await author.locator('.comment-replies .comment').filter({ hasText: `Răspuns ${stamp}` }).waitFor();
      await reader.reload();
      await reader.locator('.comment-replies .comment').filter({ hasText: `Răspuns ${stamp}` }).waitFor();
      await reader.getByText('autor', { exact: false }).first().waitFor();

      // Quoting keeps the original attached.
      await post.getByRole('button', { name: /Citează/ }).click();
      const dialog = reader.getByRole('dialog');
      await dialog.locator('textarea').fill(`Citat ${stamp}`);
      await dialog.getByRole('button', { name: 'Publică', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      await reader.goto(base);
      await card(reader, `Citat ${stamp}`).locator('.quoted-post').getByText(`Discuție ${stamp}`).waitFor();
    },

    async messages() {
      const andrei = await member('andrei_dev');
      const vlad = await member('vlad.munte', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      await vlad.goto(base);
      await vlad.locator('.mobile-bottom-nav').waitFor();
      await andrei.goto(`${base}/mesaje`);
      await andrei.getByRole('button', { name: 'Mesaj nou' }).click();
      await andrei.getByLabel('Caută o persoană').fill('vlad');
      await andrei.getByRole('dialog').getByRole('link', { name: /Vlad/ }).click();
      await andrei.waitForURL(/\/mesaje\/.+/);
      await andrei.getByLabel('Scrie un mesaj').fill(`Salut ${stamp}`);
      await andrei.getByLabel('Scrie un mesaj').press('Enter');
      await andrei.locator('.bubble-row.is-mine').filter({ hasText: `Salut ${stamp}` }).waitFor();
      // Arrives without a reload, first as a badge and then in the open thread.
      await vlad.locator('.mobile-bottom-nav .nav-badge').waitFor();
      await vlad.locator('.mobile-bottom-nav').getByRole('link', { name: /Mesaje/ }).click();
      await vlad.locator('.conversation').filter({ hasText: `Salut ${stamp}` }).click();
      await vlad.locator('.bubble').filter({ hasText: `Salut ${stamp}` }).waitFor();
      await noOverflow(vlad, 'thread');
      await andrei.getByLabel('Scrie un mesaj').fill(`Încă unul ${stamp}`);
      await andrei.getByRole('button', { name: 'Trimite mesajul' }).click();
      await vlad.locator('.bubble').filter({ hasText: `Încă unul ${stamp}` }).waitFor();
      await vlad.getByLabel('Scrie un mesaj').fill(`Primit ${stamp}`);
      await vlad.getByRole('button', { name: 'Trimite mesajul' }).click();
      await andrei.locator('.bubble').filter({ hasText: `Primit ${stamp}` }).waitFor();
      await andrei.getByText('citit').first().waitFor();
      const own = andrei.locator('.bubble-row.is-mine').filter({ hasText: `Încă unul ${stamp}` });
      await own.hover();
      await own.getByRole('button', { name: 'Șterge' }).click();
      await vlad.locator('.bubble').filter({ hasText: `Încă unul ${stamp}` }).waitFor({ state: 'detached' });
    },

    async counters() {
      const page = await member('vlad.munte');
      const reads = [];
      page.on('request', (request) => {
        const { pathname } = new URL(request.url());
        if (pathname.endsWith('/unread-count')) reads.push(pathname);
      });
      const expected = ['/api/messages/unread-count', '/api/notifications/unread-count'];
      const settle = async () => {
        await page.waitForRequest((request) => request.url().endsWith('/notifications/unread-count'));
        await page.waitForTimeout(3500);
      };
      await Promise.all([settle(), page.goto(`${base}/explorare`)]);
      assert.deepEqual(reads.sort(), expected, 'each counter is read once when the stream opens');

      reads.length = 0;
      await page.route('**/api/events', (route) => route.fulfill({ status: 503, body: '' }));
      await Promise.all([settle(), page.goto(`${base}/explorare`)]);
      assert.deepEqual(reads.sort(), expected, 'counters are still read when the stream is refused');
    },

    async profile() {
      const page = await member('radu_sunet');
      await page.goto(`${base}/u/elena_gust`);
      await page.waitForURL(/\/profile\//);
      await page.getByRole('heading', { level: 1, name: 'Elena Radu' }).waitFor();
      const follow = page.getByRole('button', { name: /^(Urmărește|Urmărești)$/ });
      const before = await follow.textContent();
      await follow.click();
      await page.getByRole('button', { name: before.trim() === 'Urmărește' ? 'Urmărești' : 'Urmărește', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Media', exact: true }).click();
      await page.waitForURL(/sectiune=media/);
      await page.locator('.post-card img.post-media').first().waitFor();
      await page.goto(`${base}/u/nu_exista_${stamp}`);
      await page.getByText('Acest nume de utilizator nu există').waitFor();
    },

    async settings() {
      const name = `setari_${stamp}`;
      const page = await newMember(name);
      await page.goto(base);
      await page.getByRole('button', { name: 'Contul meu' }).click();
      await page.getByRole('menuitem', { name: 'Setări' }).click();
      await page.getByLabel('Cine îți poate trimite mesaje').selectOption('following');
      await page.getByText('Setarea a fost salvată').waitFor();
      const indexing = page.getByRole('switch', { name: /motoarele de căutare/ });
      const enabled = await indexing.getAttribute('aria-checked');
      await indexing.click();
      await page.waitForFunction((previous) => document.querySelector('[aria-label*="motoarele de căutare"]').getAttribute('aria-checked') !== previous, enabled);
      await page.getByRole('tab', { name: /Notificări/ }).click();
      await page.getByRole('switch', { name: /Mențiuni/ }).waitFor();

      await page.getByRole('tab', { name: /Doi pași/ }).click();
      await page.getByLabel('Parola actuală').fill(PASSWORD);
      await page.getByRole('button', { name: 'Începe configurarea' }).click();
      await page.locator('.two-factor-qr').waitFor();
      const secret = (await page.locator('.two-factor-secret').textContent()).replace(/\s/g, '');
      const step = Math.floor(Date.now() / 30000);
      await page.getByLabel('Cod de verificare').fill('000000');
      await page.getByRole('button', { name: 'Activează' }).click();
      await page.getByText('Codul nu este corect').waitFor();
      await page.getByLabel('Cod de verificare').fill(totp(secret, step));
      await page.getByRole('button', { name: 'Activează' }).click();
      await page.locator('.recovery-codes').waitFor();
      const codes = await page.locator('.recovery-codes code').allTextContents();
      assert.equal(codes.length, 10);
      await page.getByRole('button', { name: 'Le-am salvat' }).click();
      await page.getByText('Verificarea în doi pași este activă').waitFor();

      const other = await visitor('second factor');
      await other.goto(`${base}/login`);
      await other.getByLabel('Adresă de email').fill(`${name}@example.invalid`);
      await other.locator('#login-password').fill(PASSWORD);
      await other.getByRole('button', { name: 'Intră în cont' }).click();
      await other.getByLabel('Cod de verificare').fill(codes[0]);
      await other.getByRole('button', { name: 'Intră în cont' }).click();
      await other.getByRole('button', { name: 'Pentru toți' }).waitFor();
      await page.getByLabel('Parola actuală').fill(PASSWORD);
      await page.getByLabel('Cod de verificare').fill(codes[1]);
      await page.getByRole('button', { name: 'Oprește verificarea' }).click();
      await page.getByRole('button', { name: 'Începe configurarea' }).waitFor();
    },

    async moderation() {
      const reporter = await member('ioana.citeste');
      const name = `spam_${stamp}`;
      const offender = await newMember(name);
      const created = await offender.context().request.post(`${base}/api/posts`, { headers: { Origin: base }, data: { content: `Reclamă ${stamp}` } });
      const { id } = await created.json();
      await reporter.goto(`${base}/post/${id}`);
      await reporter.getByRole('button', { name: 'Opțiuni postare' }).click();
      await reporter.getByRole('menuitem', { name: 'Raportează' }).click();
      await reporter.getByRole('dialog').getByRole('button', { name: /Trimite/ }).click();
      await reporter.getByRole('dialog').waitFor({ state: 'detached' });

      const staff = await member('andrei_dev');
      await staff.goto(`${base}/moderare`);
      const queue = () => staff.locator('.moderation-card').filter({ hasText: `Reclamă ${stamp}` });
      await queue().getByRole('button', { name: 'Preia raportarea' }).click();
      await staff.getByLabel('Confirmă cu parola actuală').fill(PASSWORD);
      await staff.getByRole('button', { name: 'Confirmă acțiunea' }).click();
      await staff.getByText('Raportarea a fost preluată').waitFor();
      await staff.getByRole('tab', { name: 'În analiză' }).click();
      await queue().getByRole('button', { name: 'Înregistrează decizia' }).click();
      await staff.getByLabel('Măsură pentru cont').selectOption('suspend');
      await staff.getByLabel('Elimină definitiv conținutul raportat').check();
      await staff.getByLabel('Mesaj pentru autor').fill('Reclamele repetate nu sunt permise.');
      await staff.getByLabel('Notă internă obligatorie').fill('Spam confirmat.');
      await staff.getByLabel('Confirmă cu parola actuală').fill(PASSWORD);
      await staff.getByRole('button', { name: 'Confirmă acțiunea' }).click();
      await staff.getByText('marcată drept rezolvată').waitFor();

      await offender.goto(base);
      await offender.getByText('Contul tău este restricționat').waitFor();
      await offender.getByRole('link', { name: 'Vezi detaliile' }).click();
      await offender.getByText('Reclamele repetate nu sunt permise.').waitFor();
      await offender.getByRole('button', { name: 'Contestă decizia' }).click();
      await offender.locator('.notice-card textarea').fill('A fost o greșeală.');
      await offender.getByRole('button', { name: 'Trimite contestația' }).click();
      await offender.getByText('Contestație în analiză').waitFor();
      await staff.getByRole('tab', { name: 'Contestații' }).click();
      await staff.locator('.moderation-card').filter({ hasText: name }).getByRole('button', { name: 'Admite' }).click();
      await staff.getByLabel('Notă internă obligatorie').fill('Prima abatere.');
      await staff.getByLabel('Confirmă cu parola actuală').fill(PASSWORD);
      await staff.getByRole('button', { name: 'Confirmă acțiunea' }).click();
      await staff.getByText('Contestația a fost admisă').waitFor();
      await offender.reload();
      await offender.getByText('Contestație admisă').waitFor();
      assert.equal(await offender.getByText('Contul tău este restricționat').count(), 0);
    },

    async discovery() {
      const guest = await visitor('guest');
      await guest.goto(`${base}/explorare`);
      await guest.getByRole('heading', { name: 'Subiecte active' }).waitFor();
      await guest.locator('.post-card').first().waitFor();
      await guest.locator('.post-card').first().getByRole('button', { name: /^Apreciază/ }).click();
      await guest.waitForURL(/\/login\?next=/);
      const page = await member('mara.ionescu');
      await page.goto(base);
      await page.keyboard.press('Control+k');
      await page.locator('.command-palette input').fill('explor');
      await page.keyboard.press('Enter');
      await page.waitForURL(/\/explorare$/);
      await page.locator('.trend-list a').first().click();
      await page.waitForURL(/\/search\?q=%23/);
      await page.getByText(/rezultate? pentru/).waitFor();
    },

    async layout() {
      const reference = await member('mara.ionescu');
      const state = await reference.context().storageState();
      const me = await (await reference.context().request.get(`${base}/api/auth/me`)).json();
      const [post] = await (await reference.context().request.get(`${base}/api/explore/posts?limit=1`)).json();
      const paths = ['/', '/explorare', '/mesaje', '/notificari', '/salvate', '/cereri', '/siguranta', `/profile/${me.id}`, `/profile/${me.id}?sectiune=setari`, `/post/${post.id}`, '/search?q=%23fotografie'];
      const publicPaths = ['/', '/explorare', '/login', '/register', '/despre', '/reguli', '/confidentialitate', '/termeni', '/ajutor', '/nu-exista'];
      await Promise.all([320, 390, 768, 1024, 1440].flatMap((width) => [[paths, state], [publicPaths, undefined]].map(async ([list, storageState]) => {
        const page = await visitor(`${width}px`, { viewport: { width, height: 844 }, storageState });
        for (const path of list) {
          await page.goto(base + path);
          await page.locator('main').first().waitFor();
          await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
          await noOverflow(page, `${path} at ${width}px`);
          assert.equal(await page.locator('.route-error').count(), 0, `${path} at ${width}px failed to render`);
          assert.equal(await page.locator('h1').count(), 1, `${path} at ${width}px has one main heading`);
        }
      })));
    },
  };

  let failed = false;
  for (const [name, journey] of Object.entries(journeys)) {
    if (only.length && !only.includes(name)) continue;
    const started = Date.now();
    try {
      await journey();
      assert.deepEqual(problems.splice(0), [], 'page errors');
      console.log(`${name}: passed (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    } catch (error) {
      failed = true;
      console.log(`${name}: FAILED ${error.message.split('\n').slice(0, 12).join('\n  ')}`);
      if (process.env.MEDIA_FAILURE_SHOTS) {
        const pages = contexts.flatMap((context) => context.pages());
        await Promise.all(pages.map((page, index) => page.screenshot({ path: `${process.env.MEDIA_FAILURE_SHOTS}/${name}-${index}.png` }).catch(() => {})));
      }
      problems.length = 0;
    }
    await Promise.all(contexts.splice(0).map((context) => context.close()));
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(1); });

// Uses synthetic API responses; never creates or changes production accounts.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.MEDIA_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.MEDIA_PREVIEW_URL || 'http://127.0.0.1:18307';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const account = id => ({ id, username: id === owner ? 'Mara' : 'Andrei', role: 'user', is_private: false });
const kinds = ['follow_request', 'follow_accepted', 'new_follower', 'post_like', 'post_comment'];
const fixtures = (count = 26) => Array.from({ length: count }, (_, i) => ({
  id: `inbox-${i}`, kind: kinds[i % 5], post_id: i % 5 > 2 ? `post-${i}` : null,
  is_read: i % 3 === 0, created_at: new Date(Date.UTC(2026, 10, 23, 12, 0, -i)).toISOString(),
  actor: { id: other, username: i === 0 ? '<img src=x onerror=alert(1)> & nume lung '.repeat(2) : 'Andrei', avatar_url: null },
}));
async function eventually(fn) { for (let i = 0; i < 100; i++) { if (await fn()) return; await pause(40); } assert.fail('Condition not satisfied'); }
const rows = page => page.locator('.notification-card');
const statusButton = (page, name) => page.getByRole('group', { name: 'Starea notificărilor' }).getByRole('button', { name, exact: true });

(async () => {
 const browser = await chromium.launch({ executablePath: process.env.MEDIA_CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] });
 try {
  for (const theme of ['light', 'dark']) for (const width of [320, 390, 768, 1440]) {
   const context = await browser.newContext({ viewport: { width, height: 950 }, reducedMotion: 'reduce' });
   await context.addInitScript(theme => { localStorage.setItem('theme', theme); window.inboxCsp = []; addEventListener('securitypolicyviolation', e => inboxCsp.push(e.violatedDirective)); }, theme);
   const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
   let data = fixtures(), failUnread = true, failList = false, failDelete = false, delayFollows = false;
   const requests = [], mutations = [];
   await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname, method = route.request().method();
    let body = {}, status = 200;
    if (path === '/api/auth/me') body = account(owner);
    else if (path === '/api/notifications/unread-count') body = { count: data.filter(n => !n.is_read).length };
    else if (path === '/api/notifications' && method === 'GET') {
     const filter = url.searchParams.get('status'), category = url.searchParams.get('category');
     requests.push(Object.fromEntries(url.searchParams));
     let selected = data.filter(n => (filter === 'all' || n.is_read === (filter === 'read')) &&
      (category === 'all' || (category === 'follows' ? n.kind.startsWith('follow') || n.kind === 'new_follower' : n.kind === (category === 'likes' ? 'post_like' : 'post_comment'))));
     body = selected.slice(Number(url.searchParams.get('offset')), Number(url.searchParams.get('offset')) + Number(url.searchParams.get('limit')));
     if (category === 'follows' && delayFollows) await pause(700);
     if (failList) { failList = false; status = 503; body = {}; }
    } else if (path === '/api/notifications/read-all') {
     mutations.push(path); data = data.map(n => ({ ...n, is_read: true })); body = { updated: data.length }; await pause(150);
    } else if (path.startsWith('/api/notifications/') && method !== 'GET') {
     mutations.push(path); await pause(150); const id = path.split('/')[3];
     if (method === 'DELETE') {
      if (failDelete) { failDelete = false; status = 503; } else data = data.filter(n => n.id !== id);
     } else if (path.endsWith('/unread') && failUnread) { failUnread = false; status = 503; }
     else { const read = path.endsWith('/read'); data = data.map(n => n.id === id ? { ...n, is_read: read } : n); body = { read }; }
    }
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
   });
   await page.goto(origin + '/notificari'); await eventually(async () => await rows(page).count() === 20);
   assert.equal(await page.locator('.notification-card img').count(), 0);
   assert.equal(await page.locator('#notification-inbox-3 .notification-actions a').getAttribute('href'), '/post/post-3');
   assert.equal(await page.locator('#notification-inbox-0 .notification-actions a').getAttribute('href'), '/cereri');
   assert((await page.locator('meta[name=robots]').getAttribute('content')).includes('noindex, nofollow'));
   await page.getByRole('button', { name: 'Încarcă mai multe', exact: true }).click(); await eventually(async () => await rows(page).count() === 26);
   assert.equal(requests.at(-1).offset, '20');
   failDelete = true;
   await page.locator('#notification-inbox-1').getByRole('button', { name: 'Șterge notificarea' }).click();
   await page.getByText('Modificarea nu a putut fi salvată. Încearcă din nou.', { exact: true }).waitFor(); assert.equal(await rows(page).count(), 26);
   await page.locator('#notification-inbox-1').getByRole('button', { name: 'Șterge notificarea' }).click();
   await eventually(async () => await rows(page).count() === 25); assert.equal(await page.locator('#notification-inbox-25').count(), 1);
   assert.equal(requests.at(-1).offset, '0'); assert.equal(requests.at(-1).limit, '26');
   await statusButton(page, 'Necitite').click(); await eventually(async () => (await rows(page).count()) === data.filter(n => !n.is_read).length);
   const firstUnread = data.find(n => !n.is_read).id;
   await page.locator('#notification-' + firstUnread).getByRole('button', { name: 'Marchează drept citită', exact: true }).click();
   await eventually(async () => await page.locator('#notification-' + firstUnread).count() === 0);
   assert.equal(new URL(page.url()).searchParams.get('status'), 'unread');
   await statusButton(page, 'Citite').click(); await eventually(async () => await page.locator('#notification-' + firstUnread).count() === 1);
   await page.locator('#notification-' + firstUnread).getByRole('button', { name: 'Marchează drept necitită', exact: true }).click();
   await page.getByText('Modificarea nu a putut fi salvată. Încearcă din nou.', { exact: true }).waitFor();
   assert.equal(await page.locator('#notification-' + firstUnread).count(), 1);
   await page.locator('#notification-' + firstUnread).getByRole('button', { name: 'Marchează drept necitită', exact: true }).click();
   await eventually(async () => await page.locator('#notification-' + firstUnread).count() === 0);
   await statusButton(page, 'Toate').click(); await eventually(async () => await rows(page).count() === 20);
   delayFollows = true; const beforeRace = requests.length; await page.getByLabel('Tipul activității', { exact: true }).selectOption('follows');
   await eventually(() => requests.slice(beforeRace).some(r => r.category === 'follows'));
   await page.getByLabel('Tipul activității', { exact: true }).selectOption('comments');
   await eventually(async () => await rows(page).count() === data.filter(n => n.kind === 'post_comment').length); await pause(750);
   assert.equal(await rows(page).count(), data.filter(n => n.kind === 'post_comment').length);
   assert.equal(await page.getByLabel('Tipul activității', { exact: true }).inputValue(), 'comments');
   await page.goBack(); await eventually(async () => await page.getByLabel('Tipul activității', { exact: true }).inputValue() === 'follows');
   await page.getByLabel('Tipul activității', { exact: true }).selectOption('comments');
   await eventually(async () => await rows(page).count() === data.filter(n => n.kind === 'post_comment').length);
   failList = true; await page.getByRole('button', { name: 'Reîmprospătează', exact: true }).click();
   await page.getByText('Notificările nu au putut fi încărcate. Încearcă din nou.', { exact: true }).waitFor();
   await page.getByRole('button', { name: 'Încearcă din nou', exact: true }).click();
   await eventually(async () => await rows(page).count() === data.filter(n => n.kind === 'post_comment').length);
   await page.getByRole('button', { name: 'Marchează toate ca citite', exact: true }).click();
   await page.getByText('Toate notificările vizibile au fost marcate drept citite.', { exact: true }).waitFor();
   assert(data.every(n => n.is_read));
   await statusButton(page, 'Necitite').click(); await page.getByRole('heading', { name: 'Nimic necitit în acest filtru', exact: true }).waitFor();
   await page.getByRole('button', { name: 'Vezi toate notificările', exact: true }).click(); await eventually(async () => await rows(page).count() === 20);
   assert.equal(new URL(page.url()).search, '');
   assert.equal(await statusButton(page, 'Toate').getAttribute('aria-pressed'), 'true');
   await statusButton(page, 'Toate').focus(); await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Necitite');
   if (!await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) {
    await page.screenshot({ path: '/tmp/inbox-overflow.png', fullPage: true });
    console.error(await page.evaluate(() => [...document.querySelectorAll('main *')].filter(e => { const r=e.getBoundingClientRect(); return r.right > innerWidth || r.left < 0; }).map(e => ({ tag:e.tagName, class:e.className, text:e.textContent.slice(0,60), right:e.getBoundingClientRect().right }))));
    assert.fail('Horizontal overflow');
   }
   assert.deepEqual(errors, []); assert.deepEqual(await page.evaluate(() => inboxCsp), []);
   if (process.env.MEDIA_SCREENSHOT_DIR && width === 390) await page.screenshot({ path: `${process.env.MEDIA_SCREENSHOT_DIR}/inbox-${theme}.png`, fullPage: false });
   console.log(`notifications ${theme}/${width}: filters/history, read/unread retry, delete/refill, stale requests, empty states, links and keyboard passed (${mutations.length} mutations)`);
   await context.close();
  }
  // Pagination advances by consumed rows even when concurrent insertion overlaps a page.
  {
   const context = await browser.newContext({ viewport: { width: 390, height: 900 } }); const page = await context.newPage();
   const data = fixtures(45), offsets = [];
   await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname; let body = {};
    if (path === '/api/auth/me') body = account(owner);
    if (path === '/api/notifications/unread-count') body = { count: 0 };
    if (path === '/api/notifications') {
     const offset = Number(url.searchParams.get('offset')); offsets.push(offset);
     body = offset === 0 ? data.slice(0, 20) : offset === 20 ? data.slice(19, 39) : data.slice(39);
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
   });
   await page.goto(origin + '/notificari'); await eventually(async () => await rows(page).count() === 20);
   await page.getByRole('button', { name: 'Încarcă mai multe', exact: true }).click(); await eventually(async () => await rows(page).count() === 39);
   await page.getByRole('button', { name: 'Încarcă mai multe', exact: true }).click(); await eventually(async () => await rows(page).count() === 45);
   assert.deepEqual(offsets, [0, 20, 40]);
   console.log('notification pagination: overlapping pages deduplicate and consume offsets correctly'); await context.close();
  }
  // Badge requests can finish out of order on the same mounted navbar.
  {
   const context = await browser.newContext({ viewport: { width: 390, height: 900 } }); const page = await context.newPage();
   let calls = 0;
   await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname; let body = {};
    if (path === '/api/auth/me') body = account(owner);
    if (path === '/api/notifications') body = [];
    if (path === '/api/notifications/unread-count') { const call = ++calls; await pause(call === 1 ? 800 : 20); body = { count: call === 1 ? 99 : 2 }; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
   });
   await page.goto(origin + '/notificari'); await eventually(() => calls >= 1);
   await page.evaluate(() => dispatchEvent(new CustomEvent('media:notifications-changed')));
   await eventually(async () => (await page.locator('.nav-badge').first().textContent()) === '2'); await pause(850);
   assert.equal(await page.locator('.nav-badge').first().textContent(), '2');
   console.log('notification badge: older responses cannot overwrite a later count'); await context.close();
  }
  {
   const context = await browser.newContext({ viewport: { width: 390, height: 900 } }); const page = await context.newPage();
   let viewer = owner, release; const started = new Promise(resolve => { release = resolve; });
   await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname; let body = {};
    if (path === '/api/auth/me') body = account(viewer);
    else if (path === '/api/auth/logout') { viewer = null; }
    else if (path === '/api/auth/login') { viewer = other; body = { user: account(other) }; }
    else if (path === '/api/notifications') {
     if (viewer === owner) { release(); await pause(1600); body = [{ ...fixtures(1)[0], actor: { id: owner, username: 'PrivateInboxA' } }]; }
     else body = [{ ...fixtures(1)[0], actor: { id: other, username: 'VisibleInboxB' } }];
    } else if (path === '/api/notifications/unread-count') {
     const oldViewer = viewer; if (oldViewer === owner) await pause(1600); body = { count: oldViewer === owner ? 99 : 1 };
    } else if (path === '/api/posts') body = [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
   });
   await page.goto(origin + '/notificari'); await started;
   await page.getByRole('button', { name: 'Contul meu', exact: true }).click();
   await page.getByRole('menuitem', { name: 'Deconectare', exact: true }).click();
   await page.waitForFunction(() => location.pathname === '/');
   await page.evaluate(() => { history.pushState({}, '', '/login?next=/notificari'); dispatchEvent(new PopStateEvent('popstate')); });
   await page.locator('#login-email').fill('b@example.invalid'); await page.locator('#login-password').fill('Fixture password 2026!');
   await page.getByRole('button', { name: 'Intră în cont', exact: true }).click();
   await page.getByText('VisibleInboxB', { exact: true }).waitFor(); await pause(1800);
   assert.equal(await page.getByText('PrivateInboxA', { exact: true }).count(), 0);
   assert.equal(await page.locator('.nav-badge').first().textContent(), '1');
   console.log('notification viewer race: prior account rows and badge discarded after logout/login'); await context.close();
  }
 } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });

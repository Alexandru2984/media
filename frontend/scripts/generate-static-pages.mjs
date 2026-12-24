import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distRoot = resolve(frontendRoot, 'dist');
const indexPath = resolve(distRoot, 'index.html');
const socialImage = 'https://media.micutu.com/og/media-social-preview.png';
const rootStart = '<!--media-app-root-start-->';
const rootEnd = '<!--media-app-root-end-->';

const routes = [
  {
    path: '/',
    lastModified: '2026-12-24',
    changeFrequency: 'daily',
    title: 'Media — conversații care contează',
    description: 'Descoperă o comunitate online pentru idei, imagini și conversații autentice. Creează gratuit un profil pe Media.',
    schemaType: 'WebSite',
    eyebrow: 'Comunitate independentă',
    heading: 'Un loc mai calm pentru idei, imagini și conversații autentice.',
    sections: [
      ['Publică și conversează', 'Creează postări, sondaje și citate, distribuie imagini, răspunde în fire de discuție și trimite mesaje directe.'],
      ['Descoperă subiecte', 'Pagina Explorează arată subiectele active și postările populare din conturile publice, fără să ai nevoie de cont.'],
      ['Alege-ți audiența', 'Folosește un profil public sau privat și controlează relațiile, blocările și preferințele de notificare.'],
      ['Păstrează controlul', 'Administrează sesiunile, exportă datele și folosește centrul privat de siguranță atunci când ai nevoie.'],
    ],
  },
  {
    path: '/explorare',
    lastModified: '2026-12-24',
    changeFrequency: 'daily',
    title: 'Explorează postări și subiecte — Media',
    description: 'Vezi postările populare și subiectele active din comunitatea Media, fără să ai nevoie de cont.',
    schemaType: 'CollectionPage',
    eyebrow: 'Explorează',
    heading: 'Ce se discută acum pe Media.',
    sections: [
      ['Subiecte active', 'Hashtagurile folosite recent în postările publice, de la fotografie și rețete la tehnologie.'],
      ['Postări populare', 'Conversațiile cu cele mai multe reacții și comentarii recente, numai din conturi publice.'],
      ['Oameni de urmărit', 'După conectare primești sugestii de conturi pornind de la oamenii pe care îi urmărești deja.'],
    ],
  },
  {
    path: '/despre',
    lastModified: '2026-10-28',
    changeFrequency: 'monthly',
    title: 'Despre Media — o comunitate pentru conversații autentice',
    description: 'Află cum este construită Media: o platformă socială românească, simplă, responsive și orientată către conversații autentice.',
    schemaType: 'AboutPage',
    eyebrow: 'Despre proiect',
    heading: 'O rețea socială făcută pentru conversații, nu pentru zgomot.',
    sections: [
      ['Conversația înaintea zgomotului', 'Interfața păstrează postările și oamenii în centru, fără mecanisme inutile care să concureze pentru atenție.'],
      ['Control clar asupra contului', 'Profilul, sesiunile, parola, vizibilitatea și datele pot fi administrate dintr-un singur loc.'],
      ['Siguranță construită în produs', 'Controalele de acces, raportările private și auditul de moderare sunt aplicate pe server.'],
    ],
  },
  {
    path: '/reguli',
    lastModified: '2026-12-24',
    changeFrequency: 'monthly',
    title: 'Regulile comunității — Media',
    description: 'Regulile simple care păstrează comunitatea Media sigură, autentică și primitoare pentru toată lumea.',
    schemaType: 'WebPage',
    eyebrow: 'Regulile comunității',
    heading: 'Libertatea de a vorbi vine cu grija față de ceilalți.',
    sections: [
      ['Respectă oamenii', 'Nu publica amenințări, hărțuire, atacuri țintite sau conținut care încurajează ura.'],
      ['Publică autentic', 'Nu impersona alte persoane și nu folosi platforma pentru spam, fraude sau linkuri înșelătoare.'],
      ['Protejează datele personale', 'Nu distribui fără acord informații care pot pune pe cineva în pericol.'],
      ['Ce urmează după o raportare', 'O persoană analizează raportarea. Autorul primește motivul deciziei și o poate contesta o dată.'],
    ],
  },
  {
    path: '/confidentialitate',
    lastModified: '2026-12-24',
    changeFrequency: 'monthly',
    title: 'Confidențialitate și date personale — Media',
    description: 'Află ce date prelucrează Media, cum sunt protejate și ce controale ai pentru vizibilitate, export și ștergere.',
    schemaType: 'WebPage',
    eyebrow: 'Confidențialitate',
    heading: 'Datele tale trebuie să rămână explicabile și controlabile.',
    sections: [
      ['Date și scopuri', 'Media prelucrează date de cont, conținut, relații, sesiuni și evenimente de siguranță pentru a furniza și proteja serviciul.'],
      ['Vizibilitate', 'Conturile private limitează conținutul la proprietar și urmăritorii acceptați, iar raportările rămân private.'],
      ['Profiluri și linkuri publice', 'Profilul de bază poate fi deschis fără autentificare, inclusiv pentru conturile private; preview-ul folosește imaginea generică Media.'],
      ['Motoare de căutare', 'Implicit, profilul și postările cer să nu fie indexate. Un cont public poate permite indexarea din setări și o poate retrage oricând; postările cu avertisment rămân excluse.'],
      ['Mesaje directe', 'Conversațiile sunt vizibile în aplicație numai participanților. Nu sunt criptate cap la cap, deci nu le folosi pentru parole sau documente.'],
      ['Linkuri de postare', 'Postările au linkuri directe fără cache, iar accesul este verificat la fiecare deschidere; serviciile externe pot păstra propriul preview după distribuire.'],
      ['Stocare temporară în browser', 'Schițele păstrează textul și eticheta avertismentului în sessionStorage, separat per cont și filă, pentru maximum 24 de ore; imaginile și descrierile lor nu sunt incluse.'],
      ['Control și ștergere', 'Poți administra sesiunile și preferințele, descărca un export JSON și șterge permanent contul.'],
      ['Colecții private', 'Numele colecțiilor și încadrarea postărilor salvate sunt vizibile doar proprietarului, sunt incluse în export și se șterg odată cu contul.'],
      ['Detalii opționale de profil', 'Numele afișat, pronumele, localitatea și website-ul sunt publice inclusiv pentru profiluri private. Le poți elimina prin editare, sunt incluse în export și se șterg odată cu contul.'],
    ],
  },
  {
    path: '/termeni',
    lastModified: '2026-12-24',
    changeFrequency: 'monthly',
    title: 'Termeni de utilizare — Media',
    description: 'Condițiile clare pentru folosirea Media, publicarea conținutului, conduită, moderare și închiderea contului.',
    schemaType: 'WebPage',
    eyebrow: 'Termeni de utilizare',
    heading: 'Reguli clare pentru un produs construit responsabil.',
    sections: [
      ['Conținutul tău', 'Rămâi responsabil pentru ceea ce publici și acorzi numai permisiunea tehnică necesară afișării conținutului.'],
      ['Conduită', 'Hărțuirea, impersonarea, frauda, spamul, accesul neautorizat și ocolirea controalelor nu sunt acceptate.'],
      ['Moderare', 'Deciziile sunt luate de oameni și auditate: avertisment, eliminarea conținutului sau suspendare temporară, cu motiv și drept la o contestație.'],
      ['Închiderea contului', 'Îți poți exporta datele și șterge contul după o confirmare explicită protejată prin parolă.'],
    ],
  },
  {
    path: '/ajutor',
    lastModified: '2026-12-24',
    changeFrequency: 'monthly',
    title: 'Ajutor și siguranța contului — Media',
    description: 'Ghid pentru conectare, profil privat, notificări, raportare, exportul datelor și ștergerea contului Media.',
    schemaType: 'WebPage',
    eyebrow: 'Centru de ajutor',
    heading: 'Răspunsuri directe pentru contul și siguranța ta.',
    sections: [
      ['Acces la cont', 'Sesiunile folosesc cookie-uri HttpOnly. Dintr-o sesiune activă poți schimba parola și revoca dispozitivele necunoscute. Recuperarea necesită acces la adresa de email a contului.'],
      ['Verificarea în doi pași', 'Poți cere la conectare și un cod dintr-o aplicație de autentificare. Codurile de recuperare funcționează o singură dată și îți păstrează accesul dacă pierzi telefonul.'],
      ['Postări, sondaje și mesaje', 'Poți publica text, imagini, sondaje și citate, poți menționa oameni cu @ și subiecte cu #, iar din setări alegi cine îți poate trimite mesaje.'],
      ['Notificări', 'Inboxul funcționează independent de email. Poți filtra notificările după starea citită/necitită și după urmăriri, aprecieri, comentarii sau mențiuni. Vezi deschide postarea sau comentariul respectiv. Poți marca o notificare din nou ca necitită sau o poți șterge. Marchează toate ca citite include notificările vizibile din afara filtrului, excluzând conturile blocate și silențiate. Inboxul păstrează până la 500 de notificări recente. Din setările profilului poți opri separat notificările viitoare.'],
      ['O postare în prim-plan', 'Poți fixa o singură postare proprie la începutul profilului. O alegere nouă o înlocuiește pe cea anterioară; vizibilitatea contului și ordinea cronologică a feedului rămân aceleași.'],
      ['Colecții private de postări salvate', 'Poți crea până la 30 de colecții cu nume de 1–60 de caractere. Fiecare salvare are o singură colecție opțională. Ștergerea colecției păstrează postările salvate, iar exportul include numele și încadrările private.'],
      ['Personalizează profilul', 'Poți adăuga opțional un nume afișat, pronume, o localitate și un website HTTPS. Aceste detalii sunt publice chiar pentru conturi private și pot fi șterse prin editare.'],
      ['Avertismente de conținut', 'Eticheta opțională de până la 100 de caractere oferă cititorilor alegerea de a deschide postarea. Nu modifică audiența. Textul avertismentului se păstrează în schiță și poate fi modificat sau șters prin editare.'],
      ['Siguranță și date', 'Blocarea, silențierea, raportarea, exportul și ștergerea sunt disponibile din interfața contului.'],
    ],
  },
];

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeXml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function renderSitemap() {
  const entries = routes.map((route) => {
    const canonicalUrl = `https://media.micutu.com${route.path}`;
    return `  <url>
    <loc>${escapeXml(canonicalUrl)}</loc>
    <lastmod>${route.lastModified}</lastmod>
    <changefreq>${route.changeFrequency}</changefreq>
  </url>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

function replaceMeta(html, attribute, key, content) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<meta\\b(?=[^>]*\\b${attribute}="${escapedKey}")[^>]*>`, 'i');
  const replacement = `<meta ${attribute}="${escapeHtml(key)}" content="${escapeHtml(content)}" />`;
  if (!pattern.test(html)) throw new Error(`Missing ${attribute} metadata: ${key}`);
  return html.replace(pattern, replacement);
}

function replaceLink(html, rel, href, hreflang) {
  const languageLookahead = hreflang ? `(?=[^>]*\\bhreflang="${hreflang}")` : '';
  const pattern = new RegExp(`<link\\b(?=[^>]*\\brel="${rel}")${languageLookahead}[^>]*>`, 'i');
  const languageAttribute = hreflang ? ` hreflang="${hreflang}"` : '';
  if (!pattern.test(html)) throw new Error(`Missing ${rel} link${hreflang ? ` for ${hreflang}` : ''}`);
  return html.replace(pattern, `<link rel="${rel}"${languageAttribute} href="${href}" />`);
}

function renderRoute(shell, route) {
  const canonicalUrl = `https://media.micutu.com${route.path}`;
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': route.schemaType,
    name: route.title,
    description: route.description,
    url: canonicalUrl,
    inLanguage: 'ro-RO',
    image: socialImage,
    dateModified: route.lastModified,
  };
  if (route.schemaType !== 'WebSite') {
    structuredData.isPartOf = {
      '@type': 'WebSite',
      name: 'Media',
      url: 'https://media.micutu.com/',
    };
  }

  let html = shell.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(route.title)}</title>`);
  html = replaceMeta(html, 'name', 'description', route.description);
  html = replaceMeta(html, 'property', 'og:title', route.title);
  html = replaceMeta(html, 'property', 'og:description', route.description);
  html = replaceMeta(html, 'property', 'og:url', canonicalUrl);
  html = replaceMeta(html, 'name', 'twitter:title', route.title);
  html = replaceMeta(html, 'name', 'twitter:description', route.description);
  html = replaceLink(html, 'canonical', canonicalUrl);
  html = replaceLink(html, 'alternate', canonicalUrl, 'ro-RO');
  html = replaceLink(html, 'alternate', canonicalUrl, 'x-default');

  const structuredDataPattern = /<script id="page-structured-data" type="application\/ld\+json">[\s\S]*?<\/script>/i;
  if (!structuredDataPattern.test(html)) throw new Error('Missing page structured data block');
  html = html.replace(
    structuredDataPattern,
    `<script id="page-structured-data" type="application/ld+json">${JSON.stringify(structuredData)}</script>`,
  );

  const rootPattern = /<!--media-app-root-start-->[\s\S]*?<!--media-app-root-end-->/i;
  if (!rootPattern.test(html)) throw new Error('Missing bounded application root');
  const staticSections = route.sections.map(([title, copy], index) => `
    <article class="surface guideline-card">
      <span aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
      <div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(copy)}</p></div>
    </article>`).join('');
  const staticPage = `${rootStart}<div id="root">
  <main class="public-page" id="main-content">
    <section class="public-hero public-hero-compact app-container">
      <p class="eyebrow">${escapeHtml(route.eyebrow)}</p>
      <h1>${escapeHtml(route.heading)}</h1>
      <p>${escapeHtml(route.description)}</p>
    </section>
    <section class="public-section app-container" aria-label="Rezumatul paginii">
      <div class="guidelines-list">${staticSections}
      </div>
      <nav class="footer-links" aria-label="Pagini publice">${routes.filter((other) => other.path !== route.path).map((other) => `
        <a href="${other.path}">${escapeHtml(other.eyebrow)}</a>`).join('')}
        <a href="/register">Creează un cont</a>
      </nav>
    </section>
  </main>
</div>${rootEnd}`;
  return html.replace(rootPattern, staticPage);
}

const shell = await readFile(indexPath, 'utf8');

for (const route of routes) {
  const outputPath = route.path === '/'
    ? indexPath
    : resolve(distRoot, route.path.slice(1), 'index.html');
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, renderRoute(shell, route));
}

await writeFile(resolve(distRoot, 'sitemap.xml'), renderSitemap());

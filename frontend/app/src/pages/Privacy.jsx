import PublicInformationPage from '../components/PublicInformationPage';

const sections = [
  {
    id: 'date-colectate',
    title: 'Ce date prelucrează Media',
    paragraphs: ['Media păstrează numai datele necesare contului, funcțiilor sociale, siguranței și operării serviciului. Parolele nu sunt stocate în clar, iar tokenurile de sesiune și de recuperare sunt păstrate numai sub formă de hash.'],
    items: [
      'Date de cont și profil: adresă de email, nume de utilizator, biografie, avatar și preferințe.',
      'Detalii opționale de profil: nume afișat, pronume, localitate și website. Sunt publice chiar dacă profilul este privat; le poți elimina prin editare, sunt incluse în export și se șterg odată cu contul.',
      'Conținut și relații: postări, imagini și descrierile lor, sondaje și voturi, comentarii, reacții, urmăritori, mesaje și elemente salvate.',
      'Verificarea în doi pași, dacă o activezi: secretul aplicației de autentificare este păstrat criptat, iar codurile de recuperare numai sub formă de hash.',
      'Colecții private: numele colecțiilor și încadrarea postărilor salvate sunt vizibile doar proprietarului, sunt incluse în export și se șterg odată cu contul.',
      'Siguranță: sesiuni, evenimente de securitate, blocări, silențieri, raportări și audit de moderare.',
      'Date tehnice limitate: identificator de cerere, metodă, cale, stare și durată; corpurile, parolele și query string-urile nu intră în jurnalul aplicației.',
    ],
  },
  {
    id: 'scopuri',
    title: 'De ce sunt folosite datele',
    paragraphs: ['Datele sunt folosite pentru a crea și proteja contul, a afișa conținutul publicului ales, a livra conversații și notificări, a preveni abuzul, a investiga incidente și a îndeplini obligații legale aplicabile. Nu vindem profiluri publicitare și nu construim în aplicație un istoric de navigare între site-uri.'],
  },
  {
    id: 'vizibilitate',
    title: 'Cine poate vedea conținutul',
    paragraphs: ['Identitatea de bază a profilului rămâne descoperibilă, însă un cont privat limitează postările, imaginile, comentariile și listele sociale la proprietar și urmăritorii acceptați. Blocarea se aplică pe suprafețele autentificate, iar raportările și controalele de siguranță sunt private. Într-un sondaj se văd numai totalurile; interfața nu arată cine cum a votat.'],
  },
  {
    id: 'mesaje',
    title: 'Mesaje directe',
    paragraphs: ['O conversație este vizibilă în aplicație numai celor doi participanți. Mesajele nu sunt criptate cap la cap: sunt transmise prin HTTPS și stocate în baza de date a serviciului, deci nu le folosi pentru parole, documente sau alte secrete. Centrul de moderare nu afișează conversațiile private.'],
    items: [
      'Alegi din setări cine îți poate scrie: oricine, numai conturile pe care le urmărești sau nimeni.',
      'Când ștergi un mesaj trimis, acesta dispare pentru ambii participanți.',
      'Celălalt participant vede dacă ultimul său mesaj a fost citit.',
      'Conversațiile sunt incluse în exportul tău și se șterg odată cu contul.',
    ],
  },
  {
    id: 'motoare-cautare',
    title: 'Apariția în motoarele de căutare',
    paragraphs: ['Implicit, profilul și postările tale cer motoarelor de căutare să nu le indexeze. Din Setări → Confidențialitate poți permite indexarea; se aplică numai unui cont public, iar postările cu avertisment de conținut rămân excluse. Dacă o oprești sau treci contul în privat, paginile ies din sitemap și cer din nou să nu fie indexate, însă un motor de căutare poate avea nevoie de timp pentru a elimina rezultatele deja afișate.'],
  },
  {
    id: 'profiluri-publice',
    title: 'Profiluri și linkuri publice',
    paragraphs: ['Pagina de bază a profilului poate fi deschisă fără autentificare și afișează numele de utilizator, biografia, avatarul, data aproximativă a înscrierii și numerele de postări, urmăritori și urmăriri. Setarea de cont privat protejează postările și listele sociale, dar nu ascunde această identitate de bază. Profilul intră în sitemap și poate fi indexat numai dacă ai permis asta din setări. Un link distribuit poate fi procesat de un serviciu extern conform propriilor politici; preview-ul Media folosește imaginea generică a platformei, nu avatarul.'],
  },
  {
    id: 'linkuri-postari',
    title: 'Linkuri de distribuire pentru postări',
    paragraphs: ['Fiecare postare are un link direct. Pentru un cont public, linkul și preview-ul său pot fi deschise fără autentificare; pentru un cont privat, accesul rămâne limitat la proprietar și urmăritorii acceptați. Media verifică vizibilitatea, blocările, ascunderea și existența postării la fiecare acces. Dacă distribui linkul într-un serviciu extern, acel serviciu poate genera și păstra propriul preview conform politicilor sale; trecerea contului în privat sau ștergerea oprește accesul nou prin Media, dar nu poate șterge copiile deja create în afara platformei.'],
  },
  {
    id: 'furnizori',
    title: 'Infrastructură și furnizori',
    paragraphs: ['Traficul public trece prin Cloudflare Tunnel și Nginx către aplicația găzduită pe un VPS. Datele aplicației sunt stocate în MariaDB. Adresa de email a contului este folosită pentru fluxurile de verificare și recuperare.'],
  },
  {
    id: 'stocare-browser',
    title: 'Ce rămâne temporar în browser',
    paragraphs: ['Sesiunea contului folosește un cookie HttpOnly, care nu este citit de codul JavaScript al interfeței. Preferința de temă este păstrată local în browser. Când scrii o postare, Media poate păstra temporar textul și eticheta avertismentului în sessionStorage, separat pentru contul curent și fila curentă, ca să le poți recupera după un refresh sau o eroare. Imaginea selectată și descrierea ei nu intră în schiță.'],
    items: [
      'Textul schiței este limitat la 500 de caractere, avertismentul la 100; nu sunt trimise către server înainte de publicare.',
      'Restaurarea este o alegere explicită; poți șterge schița fără să o încarci în editor.',
      'Copia temporară este eliminată la publicare, ștergere, golirea textului sau logout și expiră după maximum 24 de ore.',
      'Dacă browserul blochează sessionStorage, postarea poate fi scrisă și publicată, dar recuperarea temporară nu este disponibilă.',
    ],
  },
  {
    id: 'retentie',
    title: 'Păstrare și ștergere',
    paragraphs: ['Notificările sunt limitate la 500 de înregistrări per destinatar, iar activitatea de securitate afișată utilizatorului are o fereastră limitată. Ștergerea contului elimină în cascadă datele operaționale și programează eliminarea fișierelor administrate. Unele referințe de audit ale rolurilor de moderare pot rămâne pentru responsabilitate. Politica completă pentru backupuri, termene juridice și legal hold este încă în curs de formalizare și nu este prezentată aici ca fiind finalizată.'],
  },
  {
    id: 'controale',
    title: 'Controalele tale',
    paragraphs: ['Din setările profilului poți administra sesiunile, parola, emailul, verificarea în doi pași, vizibilitatea contului, cine îți poate scrie și preferințele de notificare. Poți descărca o copie JSON protejată prin parolă și poți șterge permanent contul prin confirmare dublă. Centrul de siguranță oferă acces la raportări, decizii de moderare, silențieri și postări ascunse. Nu publica date personale în issue-uri GitHub publice.'],
  },
];

export default function Privacy() {
  return (
    <PublicInformationPage
      metaTitle="Confidențialitate și date personale — Media"
      description="Află ce date prelucrează Media, cum sunt protejate și ce controale ai pentru vizibilitate, export și ștergere."
      canonicalPath="/confidentialitate"
      eyebrow="Confidențialitate"
      title="Datele tale trebuie să rămână explicabile și controlabile."
      introduction="Această pagină descrie practicile tehnice observabile ale platformei și limitele care mai trebuie formalizate. Preferăm precizia în locul promisiunilor vagi."
      updatedAt="24 decembrie 2026"
      sections={sections}
      notice={{ title: 'Controlul contului', copy: 'Revizuiește vizibilitatea profilului, sesiunile active și datele de contact din setări. Păstrează accesul la adresa de email asociată contului.' }}
      callout={{
        eyebrow: 'Control direct',
        title: 'Verifică setările înainte să publici.',
        copy: 'Alege vizibilitatea potrivită, revizuiește sesiunile active și folosește exportul înaintea unei ștergeri definitive.',
        actions: [
          { href: '/login', label: 'Deschide contul', primary: true },
          { href: '/ajutor', label: 'Vezi ajutorul' },
        ],
      }}
    />
  );
}

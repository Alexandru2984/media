import PublicInformationPage from '../components/PublicInformationPage';

const sections = [
  {
    id: 'acces',
    title: 'Conectare și acces la cont',
    paragraphs: ['Autentificarea folosește un cookie de sesiune HttpOnly, nu un token vizibil în browser. Dacă ești deja conectat, verifică sesiunile active din setările profilului și revocă dispozitivele necunoscute. Nu trimite nimănui parola, cookie-ul sau linkurile de unică folosință.'],
    items: ['Recuperarea parolei necesită acces la adresa de email a contului. Dacă mesajul nu apare, verifică și folderul spam.', 'Dacă sesiunea ta este încă activă, schimbă parola direct din setări și verifică toate sesiunile.', 'Dacă nu mai ai nicio sesiune, folosește fluxul de recuperare și evită cererile repetate într-un interval scurt.'],
  },
  {
    id: 'doi-pasi',
    title: 'Verificarea în doi pași',
    paragraphs: ['Din Setări → Doi pași poți cere la conectare și un cod dintr-o aplicație de autentificare. Scanează codul QR, confirmă cu primul cod și salvează codurile de recuperare într-un loc sigur: fiecare funcționează o singură dată și este calea de acces dacă pierzi telefonul.'],
  },
  {
    id: 'vizibilitate',
    title: 'Profil privat și relații',
    paragraphs: ['Un profil privat cere aprobarea urmăritorilor înainte de a le oferi acces la postări și media protejată. Poți anula cereri, elimina relații prin unfollow și bloca un cont. Identitatea de bază a profilului rămâne descoperibilă pentru ca oamenii să poată găsi contul corect.'],
  },
  {
    id: 'publicare',
    title: 'Postări, sondaje și citate',
    paragraphs: ['O postare poate conține text, o imagine cu descriere, un sondaj cu 2–4 variante sau citatul altei postări. Scrie @ pentru a menționa pe cineva și # pentru un subiect. Rezultatele unui sondaj apar după ce votezi sau după încheiere. Comentariile au răspunsuri grupate, iar pe lângă apreciere poți alege o reacție.'],
  },
  {
    id: 'explorare',
    title: 'Explorează',
    paragraphs: ['Explorează arată subiectele active și postările cu cele mai multe interacțiuni recente, numai din conturi publice. Fluxul principal rămâne cronologic, iar Urmărești arată doar conturile alese de tine.'],
  },
  {
    id: 'mesaje',
    title: 'Mesaje directe',
    paragraphs: ['Deschide Mesaje sau butonul Mesaj de pe un profil. Din setări alegi cine îți poate scrie: oricine, numai conturile pe care le urmărești sau nimeni. Blocarea oprește conversația în ambele sensuri. Poți șterge un mesaj trimis; dispare pentru amândoi. Mesajele nu sunt criptate cap la cap, deci nu trimite parole sau documente.'],
  },
  {
    id: 'postare-fixata',
    title: 'O postare în prim-plan',
    paragraphs: ['Apasă pictograma de fixare din acțiunile unei postări proprii pentru a o afișa prima pe profil. Poți fixa o singură postare; o alegere nouă o înlocuiește pe cea anterioară. Apasă din nou pentru a anula fixarea. Vizibilitatea rămâne cea a contului, iar feedul păstrează ordinea cronologică.'],
  },
  {
    id: 'colectii-private',
    title: 'Colecții private de postări salvate',
    paragraphs: ['În Salvate poți crea până la 30 de colecții, cu nume de 1–60 de caractere. Alege colecția sub fiecare postare salvată; o postare poate aparține unei singure colecții. Filtrul Fără colecție arată salvările neorganizate. Ștergerea unei colecții păstrează postările salvate. Numele și încadrările sunt private și apar în exportul contului.'],
  },
  {
    id: 'detalii-profil',
    title: 'Personalizează profilul',
    paragraphs: ['Din Editează profilul poți adăuga un nume afișat, pronume, o localitate și un website HTTPS. Sunt opționale și publice, inclusiv pentru un cont privat. Numele de utilizator rămâne identificatorul contului. Șterge câmpurile și salvează pentru a elimina detaliile. Nu publica adrese sau linkuri care conțin informații confidențiale.'],
  },
  {
    id: 'avertismente',
    title: 'Avertismente de conținut',
    paragraphs: ['Deschide Avertisment de conținut în editor și adaugă o etichetă de până la 100 de caractere, de exemplu pentru spoilere. Cititorii pot deschide explicit conținutul. Audiența stabilește în continuare cine are acces; avertismentul nu face o postare publică privată. Eticheta se păstrează în schiță și poate fi modificată sau eliminată prin editare. Previzualizările declarate folosesc o imagine generică; serviciile externe pot păstra copii mai vechi.'],
  },
  {
    id: 'notificari',
    title: 'Notificări',
    paragraphs: ['Inboxul din aplicație funcționează independent de email. Poți filtra notificările după starea citită/necitită și după urmăriri, aprecieri, comentarii sau mențiuni. Vezi deschide postarea sau chiar comentariul respectiv. Poți marca o notificare din nou ca necitită sau o poți șterge. Marchează toate ca citite se aplică tuturor notificărilor vizibile, inclusiv celor din afara filtrului; conturile blocate și silențiate sunt excluse. Inboxul păstrează până la 500 de notificări recente. Din Setări → Notificări poți opri separat cererile de urmărire, acceptările, urmăritorii noi, aprecierile, comentariile, răspunsurile și mențiunile. Preferința se aplică evenimentelor viitoare și nu rescrie istoricul existent.'],
  },
  {
    id: 'siguranta',
    title: 'Siguranță și raportare',
    paragraphs: ['Folosește blocarea când ai nevoie să întrerupi interacțiunea, silențierea când vrei doar să nu mai vezi un cont și ascunderea pentru o postare individuală. Raportările sunt private față de contul raportat și pot fi revizuite sau retrase din Centrul de siguranță cât timp sunt deschise. Dacă o decizie de moderare te privește, o găsești tot acolo, la Decizii, împreună cu motivul și posibilitatea de a o contesta o dată. Pentru pericol imediat, contactează serviciile locale de urgență; Media nu este un serviciu de intervenție.'],
  },
  {
    id: 'date',
    title: 'Export și ștergere',
    paragraphs: ['Exportul produce un fișier JSON și cere parola curentă. Ștergerea contului cere parola plus fraza exactă de confirmare și nu poate fi anulată după finalizare. Descarcă exportul înainte de ștergere și păstrează-l într-un loc sigur; poate include conversații și metadate personale.'],
  },
  {
    id: 'diagnostic',
    title: 'Când ceva nu funcționează',
    paragraphs: ['Reîncarcă pagina, verifică dacă browserul acceptă cookie-uri same-site și notează identificatorul de cerere afișat de o eroare. Nu publica emailuri, parole, exporturi sau capturi cu date private într-un issue public. Starea tehnică observabilă este disponibilă prin endpointurile de sănătate, dar acestea nu dezvăluie detalii despre infrastructură.'],
  },
];

export default function Help() {
  return (
    <PublicInformationPage
      metaTitle="Ajutor și siguranța contului — Media"
      description="Ghid pentru conectare, profil privat, notificări, raportare, exportul datelor și ștergerea contului Media."
      canonicalPath="/ajutor"
      eyebrow="Centru de ajutor"
      title="Răspunsuri directe pentru contul și siguranța ta."
      introduction="Începe cu pașii de mai jos. Ei descriu comportamentul actual al produsului, inclusiv limitările cunoscute, fără să presupună că emailul funcționează."
      updatedAt="24 decembrie 2026"
      sections={sections}
      notice={{ title: 'Protejează accesul la cont', copy: 'Păstrează accesul la adresa de email asociată contului. Dintr-o sesiune activă poți schimba parola și revoca dispozitivele pe care nu le recunoști.' }}
      callout={{
        eyebrow: 'Mai întâi, protejează contul',
        title: 'Ai încă o sesiune activă?',
        copy: 'Folosește-o pentru a schimba parola și a revoca dispozitivele pe care nu le recunoști. Evită să ieși din ultima sesiune înainte să verifici accesul.',
        actions: [
          { href: '/login', label: 'Deschide conectarea', primary: true },
          { href: '/confidentialitate', label: 'Cum folosim datele' },
        ],
      }}
    />
  );
}

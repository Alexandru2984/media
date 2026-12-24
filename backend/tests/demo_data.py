"""Realistic demo content for a disposable stack, created through the public API."""
import math
import struct
import zlib

PEOPLE = [
    ("mara.ionescu", "Mara Ionescu", "Fotografie de stradă, cafele lungi și orașe mici."),
    ("andrei_dev", "Andrei Popa", "Scriu Rust ziua și repar biciclete seara."),
    ("ioana.citeste", "Ioana Dinu", "O carte pe săptămână. Recomandări sincere, fără note."),
    ("vlad.munte", "Vlad Munteanu", "Trasee, hărți și răsărituri prinse la timp."),
    ("elena_gust", "Elena Radu", "Rețete simple pentru oameni ocupați."),
    ("radu_sunet", "Radu Stan", "Înregistrări de teren și sintetizatoare vechi."),
]
POSTS = [
    (0, "Lumina de la șase dimineața pe strada Lăpușneanu. Merită trezitul. #fotografie #iași", (238, 140, 90)),
    (1, "Am înlocuit un lanț întreg de unelte cu un singur fișier de 80 de linii. Uneori cel mai bun cod e cel șters. #tehnologie #rust", None),
    (2, "Am terminat „Solenoid” după trei luni. Nu știu dacă e un roman sau un loc în care am locuit. #cărți", None),
    (3, "Creasta era în nori, dar valea s-a deschis exact cât să bem ceaiul. @mara.ionescu, data viitoare vii și tu! #munte #natură", (70, 130, 150)),
    (4, "Supă cremă de dovleac: dovleac copt, usturoi, lapte de cocos, chimen. Atât. #rețete", (225, 150, 50)),
    (5, "Am înregistrat ploaia pe un acoperiș de tablă timp de 40 de minute. Cel mai bun metronom. #muzică", None),
    (0, "Trei cadre bune dintr-o rolă de 36. O zi bună. #fotografie", None),
    (1, "Sfat mic: scrie testul care ți-ar fi prins bugul de ieri, nu pe cel mai elegant. #tehnologie", None),
]
COMMENTS = [
    (0, 3, "Ce lumină! Ce obiectiv ai folosit?"), (0, 4, "Parcă simt aerul rece."), (1, 5, "Subscriu. Ștergerea e o funcționalitate."),
    (2, 0, "Exact așa l-am simțit și eu."), (3, 0, "Mă înscriu! Când plecați?"), (3, 2, "Ce loc e acesta?"), (4, 1, "Am încercat aseară, e excelentă."),
]


def gradient_png(color, width=1200, height=800):
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            shade = 0.55 + 0.45 * (1 - y / height) + 0.08 * math.sin(x / 90 + y / 60)
            rows += bytes(max(0, min(255, int(channel * shade))) for channel in color)
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(rows), 6)) + chunk(b"IEND", b""))


def seed(stack):
    people = []
    for username, display_name, bio in PEOPLE:
        member = stack.member(username)
        member.put("/users/me/profile", {"username": username, "bio": bio, "avatar_url": None, "profile_details": {
            "display_name": display_name, "pronouns": None, "location": "România", "website_url": None}})
        people.append(member)
    for index, member in enumerate(people):
        for offset in (1, 2, 3):
            member.put(f"/users/{people[(index + offset) % len(people)].id}/follow")
    posts = []
    for author, content, color in POSTS:
        image = None
        if color:
            image = people[author].upload("/posts/upload-image", "image", gradient_png(color, 900, 600))["image_url"]
        posts.append(people[author].post("/posts", {"content": content, "image_url": image,
                                                    "image_alt": "Peisaj în culori calde" if image else ""}))
    poll = people[4].post("/posts", {"content": "Ce gătim duminică? #rețete", "poll": {
        "options": ["Paste cu ciuperci", "Ciorbă de legume", "Ceva la cuptor"], "duration_hours": 48}})
    for member, position in zip((people[0], people[1], people[2], people[3]), (0, 0, 2, 0)):
        member.post(f"/posts/{poll['id']}/poll/vote", {"position": position})
    people[2].post("/posts", {"content": "Asta e definiția unei dimineți bune.", "quoted_post_id": posts[0]["id"]})
    for index, reaction in enumerate(("love", "wow", "fire", "love", "clap")):
        for post in posts[: 5 - index]:
            people[(index + 1) % len(people)].put(f"/posts/{post['id']}/reaction", {"reaction": reaction})
    for post, author, content in COMMENTS:
        comment = people[author].post(f"/posts/{posts[post]['id']}/comments", {"content": content})
        if content.endswith("?"):
            people[POSTS[post][0]].post(f"/posts/{posts[post]['id']}/comments", {"content": "Îți scriu în privat!", "parent_id": comment["id"]})
    for sender, receiver, content in ((3, 0, "Salut! Vii sâmbătă pe traseu?"), (0, 3, "Da! La ce oră plecăm?"),
                                      (3, 0, "La 6 din gară. Ia ceva călduros."), (1, 0, "Pot folosi poza ta pe blog?")):
        people[sender].post("/messages", {"receiver_id": people[receiver].id, "content": content})
    stack.sql(f"UPDATE users SET role='admin' WHERE id='{people[1].id}'")
    return people

#!/usr/bin/env python3
"""HTTP checks for member-facing features, on a disposable database and API."""
import base64
import hashlib
import hmac
import struct
import sys
import threading
import time
import urllib.error
import urllib.request

from stack import PASSWORD, Client, disposable_stack


def check_messages(stack):
    ana, bogdan, carla = (stack.member(name) for name in ("dm_ana", "dm_bogdan", "dm_carla"))
    guest = stack.anonymous()
    for path in ("/conversations", "/messages/unread-count", f"/messages?user_id={ana.id}", "/users/me/message-policy", "/events"):
        guest.get(path, 401)
    assert ana.get("/conversations") == []
    first = ana.post("/messages", {"receiver_id": bogdan.id, "content": "  Salut <b>Bogdan</b>  "})
    assert first["content"] == "Salut <b>Bogdan</b>" and first["read"] is False
    for index in range(1, 6):
        ana.post("/messages", {"receiver_id": bogdan.id, "content": f"mesaj {index}"})
    assert bogdan.get("/messages/unread-count") == {"count": 6}
    inbox = bogdan.get("/conversations")
    assert len(inbox) == 1 and inbox[0]["unread_count"] == 6 and inbox[0]["user"]["id"] == ana.id
    assert inbox[0]["last_message"] == "mesaj 5" and inbox[0]["last_message_is_mine"] is False
    assert ana.get("/conversations")[0]["last_message_is_mine"] is True

    page = bogdan.get(f"/messages?user_id={ana.id}&limit=2")
    assert [item["content"] for item in page] == ["mesaj 4", "mesaj 5"]
    older = bogdan.get(f"/messages?user_id={ana.id}&limit=10&before={page[0]['id']}")
    assert [item["content"] for item in older] == ["Salut <b>Bogdan</b>", "mesaj 1", "mesaj 2", "mesaj 3"]
    newer = bogdan.get(f"/messages?user_id={ana.id}&after={older[-1]['id']}")
    assert [item["content"] for item in newer] == ["mesaj 4", "mesaj 5"]
    assert bogdan.get("/messages/unread-count") == {"count": 0}
    assert all(item["read"] for item in ana.get(f"/messages?user_id={bogdan.id}"))

    # A cursor from someone else's conversation is not accepted as a position.
    carla.get(f"/messages?user_id={ana.id}&before={first['id']}", 404)
    assert carla.get(f"/messages?user_id={ana.id}") == []
    for query in ("", "?user_id=x", f"?user_id={ana.id}", f"?user_id={bogdan.id}&before=1", f"?user_id={bogdan.id}&limit=0",
                  f"?user_id={bogdan.id}&before={first['id']}&after={first['id']}"):
        ana.get("/messages" + query, 400)
    for payload, status in (({"receiver_id": ana.id, "content": "eu"}, 400), ({"receiver_id": bogdan.id, "content": "  "}, 400),
                            ({"receiver_id": bogdan.id, "content": "x" * 5001}, 400), ({"receiver_id": first["id"], "content": "x"}, 404)):
        ana.post("/messages", payload, status)
    ana.post("/messages", {"receiver_id": bogdan.id, "content": "x"}, 403, origin="https://evil.example")

    # Only the sender can withdraw a message.
    bogdan.delete(f"/messages/{first['id']}", expected=404)
    carla.delete(f"/messages/{first['id']}", expected=404)
    ana.delete(f"/messages/{first['id']}")
    ana.delete(f"/messages/{first['id']}", expected=404)
    assert "Salut" not in str(bogdan.get(f"/messages?user_id={ana.id}"))

    # Policy: existing correspondents may still be answered.
    assert carla.get("/users/me/message-policy") == {"message_policy": "everyone"}
    assert ana.get(f"/users/{carla.id}")["can_message"] is True
    assert guest.get(f"/users/{carla.id}")["can_message"] is False
    assert ana.get(f"/users/{ana.id}")["can_message"] is False
    carla.put("/users/me/message-policy", {"message_policy": "friends"}, 400)
    carla.put("/users/me/message-policy", {"message_policy": "following"})
    assert ana.get(f"/users/{carla.id}")["can_message"] is False
    ana.post("/messages", {"receiver_id": carla.id, "content": "x"}, 403)
    carla.put(f"/users/{ana.id}/follow")
    assert ana.get(f"/users/{carla.id}")["can_message"] is True
    ana.post("/messages", {"receiver_id": carla.id, "content": "urmărit"})
    carla.put("/users/me/message-policy", {"message_policy": "nobody"})
    ana.post("/messages", {"receiver_id": carla.id, "content": "x"}, 403)
    carla.post("/messages", {"receiver_id": ana.id, "content": "răspuns"})
    ana.post("/messages", {"receiver_id": carla.id, "content": "permis după răspuns"})

    # A block hides the conversation in both directions.
    ana.put(f"/users/{bogdan.id}/block")
    for sender, receiver in ((ana, bogdan), (bogdan, ana)):
        sender.post("/messages", {"receiver_id": receiver.id, "content": "x"}, 403)
        sender.get(f"/messages?user_id={receiver.id}", 403)
        assert all(item["user"]["id"] != receiver.id for item in sender.get("/conversations"))
    ana.delete(f"/users/{bogdan.id}/block")

    # Per-account budgets, evaluated against stored history.
    stack.sql("INSERT INTO messages (id,sender_id,receiver_id,content,created_at) "
              f"SELECT UUID(),'{ana.id}','{bogdan.id}','budget',UTC_TIMESTAMP(6) FROM seq_1_to_30")
    ana.post("/messages", {"receiver_id": bogdan.id, "content": "x"}, 429)
    stack.sql("DELETE FROM messages WHERE content='budget'")
    stack.sql("INSERT INTO users (id,username,email,password_hash) "
              "SELECT CONCAT('00000000-0000-4000-8000-',LPAD(seq,12,'0')),CONCAT('dm_bulk_',seq),CONCAT('dm_bulk_',seq,'@example.invalid'),'x' FROM seq_1_to_20;"
              "INSERT INTO messages (id,sender_id,receiver_id,content,created_at) "
              f"SELECT UUID(),'{bogdan.id}',CONCAT('00000000-0000-4000-8000-',LPAD(seq,12,'0')),'bulk',UTC_TIMESTAMP(6)-INTERVAL 5 MINUTE FROM seq_1_to_20")
    bogdan.post("/messages", {"receiver_id": carla.id, "content": "x"}, (403, 429))
    diana = stack.member("dm_diana")
    bogdan.post("/messages", {"receiver_id": diana.id, "content": "x"}, 429)
    bogdan.post("/messages", {"receiver_id": ana.id, "content": "conversația existentă rămâne"})
    stack.sql("DELETE FROM users WHERE username LIKE 'dm_bulk_%'")

    exported = carla.post("/users/me/export", {"password": PASSWORD})
    assert exported["format_version"] == 13 and exported["settings"] == {"message_policy": "nobody", "search_indexing": False}
    assert len(exported["messages"]) == 3


def check_events(stack):
    reader, writer = stack.member("ev_reader"), stack.member("ev_writer")
    received, opened = [], threading.Event()

    def listen():
        request = urllib.request.Request(stack.base + "/api/events", headers={"Cookie": reader.cookie, "Origin": stack.origin})
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                assert response.headers["Content-Type"].startswith("text/event-stream")
                assert response.headers["X-Accel-Buffering"] == "no"
                assert response.headers["Cache-Control"] == "private, no-store"
                for line in response:
                    if line.startswith(b"event:"):
                        received.append(line.split(b":", 1)[1].strip().decode())
                        opened.set()
                    elif line.startswith(b"data:"):
                        assert line.strip() == b"data: 1", "live hints must not carry content"
                    if len(received) >= 4:
                        return
        except TimeoutError:
            pass

    thread = threading.Thread(target=listen, daemon=True)
    thread.start()
    assert opened.wait(5), "event stream did not open"
    writer.post("/messages", {"receiver_id": reader.id, "content": "secret"})
    writer.put(f"/users/{reader.id}/follow")
    post = reader.post("/posts", {"content": "eveniment"})
    writer.put(f"/posts/{post['id']}/like", expected=(200, 404, 405))
    writer.post(f"/posts/{post['id']}/comments", {"content": "comentariu"})
    thread.join(8)
    assert received[:3] == ["ready", "messages", "notifications"], received
    assert set(received) <= {"ready", "messages", "notifications"}
    stack.checks += 3

    streams = []
    try:
        for _ in range(6):
            streams.append(urllib.request.urlopen(urllib.request.Request(stack.base + "/api/events", headers={"Cookie": writer.cookie}), timeout=5))
        writer.get("/events", 429)
    finally:
        for stream in streams:
            stream.close()


def check_identity(stack):
    guest = stack.anonymous()
    account = {"username": "id_ana", "email": "id_ana@example.invalid", "password": PASSWORD}
    for change in ({"username": "ab"}, {"username": "ana pop"}, {"username": "\u0430na.pop"}, {"username": "ana\u200b"}, {"username": "Admin"},
                   {"password": "aaaaaaaaaaaa"}, {"password": "Password2026!"}, {"password": "id_ana123456"}, {"password": "123456789012"}):
        guest.post("/auth/register", {**account, **change}, 400)
    ana = stack.member("id_ana")
    guest.post("/auth/register", {**account, "email": "other@example.invalid", "username": "ID_ANA"}, 409)
    assert stack.sql(f"SELECT COUNT(*) FROM email_tokens WHERE user_id='{ana.id}' AND token_type='verification'") == "1"

    # A username from before the current rules keeps working until it is changed.
    stack.sql(f"UPDATE users SET username='Ana Veche' WHERE id='{ana.id}'")
    ana.put("/users/me/profile", {"username": "Ana Veche", "bio": "păstrat"})
    ana.put("/users/me/profile", {"username": "Ana Nouă"}, 400)
    ana.put("/users/me/profile", {"username": "ana.noua"})
    details = {"display_name": None, "pronouns": None, "location": None, "website_url": None}
    for name in ("Ana\u202eadmin", "\u200d\u200d", "a\u3164b"):
        ana.put("/users/me/profile", {"profile_details": {**details, "display_name": name}}, 400)
    ana.put("/users/me/profile", {"profile_details": {**details, "display_name": "Ana Ștefan 👩\u200d💻"}})

    # Mail budgets: verification is explicit, recovery stays indistinguishable.
    tokens = lambda kind: stack.sql(f"SELECT COUNT(*) FROM email_tokens WHERE user_id='{ana.id}' AND token_type='{kind}'")
    answers = {str(guest.post("/auth/forgot-password", {"email": address})) for address in ["id_ana@example.invalid"] * 5 + ["nimeni@example.invalid"]}
    assert len(answers) == 1 and tokens("password_reset") == "3"
    for expected in (500, 500, 429):  # The fixture mail host never resolves.
        ana.post("/auth/send-verification", {}, expected)
    assert tokens("verification") == "3"
    for index, expected in enumerate((500, 500, 500, 429)):
        ana.post("/users/me/change-email", {"new_email": f"nou{index}@example.invalid", "password": PASSWORD}, expected)

    # Failed passwords are bounded per account, on every entry point together.
    login = lambda email, password, expected: guest.post("/auth/login", {"email": email, "password": password}, expected)
    for index in range(20):
        if index % 4:
            login("id_ana@example.invalid", "parolă greșită", 401)
        else:
            ana.post("/users/me/export", {"password": "parolă greșită"}, 401)
        login("nimeni@example.invalid", "parolă greșită", 401)
    login("id_ana@example.invalid", PASSWORD, 429)
    login("nimeni@example.invalid", PASSWORD, 429)
    ana.post("/users/me/export", {"password": PASSWORD}, 429)
    ana.get("/auth/me")
    assert [event["event_type"] for event in ana.get("/auth/security-events")["events"]].count("login_throttled") == 1
    other = stack.member("id_other")
    login("id_other@example.invalid", PASSWORD, 200)
    # A completed recovery proves ownership and lifts the lockout.
    secret = "R" * 48
    stack.sql(f"INSERT INTO email_tokens (id,user_id,token,token_type,expires_at) VALUES (UUID(),'{ana.id}',SHA2('{secret}',256),'password_reset',UTC_TIMESTAMP()+INTERVAL 1 HOUR)")
    guest.post("/auth/reset-password", {"token": secret, "password": "parolaparola1"}, 400)
    guest.post("/auth/reset-password", {"token": secret, "password": "Altă frază lungă 2026"})
    login("id_ana@example.invalid", "Altă frază lungă 2026", 200)

    # Publishing budgets.
    post = other.post("/posts", {"content": "prima"})
    stack.sql(f"INSERT INTO posts (id,user_id,content,created_at) SELECT UUID(),'{other.id}','buget',UTC_TIMESTAMP() FROM seq_1_to_10")
    other.post("/posts", {"content": "x"}, 429)
    stack.sql(f"INSERT INTO comments (id,post_id,user_id,content,created_at) SELECT UUID(),'{post['id']}','{other.id}','buget',UTC_TIMESTAMP() FROM seq_1_to_20")
    other.post(f"/posts/{post['id']}/comments", {"content": "x"}, 429)


def inbox(member, category="all"):
    return [(item["kind"], item["actor"]["username"]) for item in member.get(f"/notifications?category={category}&limit=50")]


def check_threads(stack):
    ana, bob, eve, dan = (stack.member(f"th_{name}") for name in ("ana", "bob", "eve", "dan"))
    guest = stack.anonymous()
    post = ana.post("/posts", {"content": "Subiect nou #Rust cu @th_bob și @th_nimeni"})
    path = f"/posts/{post['id']}"
    assert inbox(bob) == [("mention", "th_ana")]

    root = bob.post(path + "/comments", {"content": "Prima părere"})
    assert root["parent_id"] is None and root["user"]["username"] == "th_bob" and root["can_delete"] is True
    reply = eve.post(path + "/comments", {"content": "Răspuns pentru @th_dan", "parent_id": root["id"]})
    nested = ana.post(path + "/comments", {"content": "Răspuns la răspuns", "parent_id": reply["id"]})
    assert reply["parent_id"] == nested["parent_id"] == root["id"] and nested["is_post_author"] is True
    assert inbox(bob, "comments") == [("comment_reply", "th_eve")] and inbox(dan) == [("mention", "th_eve")]
    assert inbox(eve) == [("comment_reply", "th_ana")]
    assert inbox(ana) == [("post_comment", "th_eve"), ("post_comment", "th_bob")]
    notice = dan.get("/notifications")[0]
    assert notice["comment_id"] == reply["id"] and notice["post_id"] == post["id"] and notice["excerpt"] == "Răspuns pentru @th_dan"
    for index in range(4):
        bob.post(path + "/comments", {"content": f"în fir {index}", "parent_id": root["id"]})
    assert ana.get(path)["comments_count"] == 7

    threads = guest.get(path + "/comments")
    assert len(threads) == 1 and threads[0]["replies_count"] == 6 and len(threads[0]["replies"]) == 3
    assert [item["id"] for item in threads[0]["replies"][:2]] == [reply["id"], nested["id"]]
    assert threads[0]["can_delete"] is False and threads[0]["replies"][1]["is_post_author"] is True
    assert len(guest.get(f"/comments/{root['id']}/replies?offset=3")) == 3
    second = eve.post(path + "/comments", {"content": "Alt fir"})
    assert dan.post(f"/comments/{second['id']}/like") == {"liked": True, "likes_count": 1}
    assert [item["id"] for item in guest.get(path + "/comments?sort=top")] == [second["id"], root["id"]]
    assert [item["id"] for item in guest.get(path + "/comments?limit=1&offset=1")] == [second["id"]]
    guest.get(path + "/comments?sort=random", 400)
    assert ("comment_like", "th_dan") in inbox(eve, "likes")
    assert dan.post(f"/comments/{second['id']}/like") == {"liked": False, "likes_count": 0}
    assert ("comment_like", "th_dan") not in inbox(eve, "likes")
    guest.post(f"/comments/{second['id']}/like", {}, 401)

    other = ana.post("/posts", {"content": "Altă postare"})
    bob.post(f"/posts/{other['id']}/comments", {"content": "x", "parent_id": root["id"]}, 400)
    bob.post(path + "/comments", {"content": "x", "parent_id": other["id"]}, 404)

    # Muted and blocked people disappear from the list and from the counts shown in it.
    dan.put(f"/users/{eve.id}/mute")
    thread = dan.get(path + "/comments")
    assert len(thread) == 1 and thread[0]["replies_count"] == 5 and all(item["user"]["id"] != eve.id for item in thread[0]["replies"])
    dan.delete(f"/users/{eve.id}/mute")

    # Repeated comments from one person stay one entry that follows the newest.
    chatty = ana.post("/posts", {"content": "întrebare"})["id"]
    for text in ("prima", "a doua"):
        latest = dan.post(f"/posts/{chatty}/comments", {"content": text})["id"]
    entries = [item for item in ana.get("/notifications") if item["kind"] == "post_comment" and item["post_id"] == chatty]
    assert [(item["comment_id"], item["excerpt"]) for item in entries] == [(latest, "a doua")]
    pointed = lambda: [item["comment_id"] for item in ana.get("/notifications") if item["kind"] == "post_comment" and item["post_id"] == chatty]
    dan.delete(f"/comments/{latest}")
    remaining = ana.get(f"/posts/{chatty}/comments")
    assert len(remaining) == 1 and pointed() == [remaining[0]["id"]]
    dan.delete(f"/comments/{remaining[0]['id']}")
    assert pointed() == []

    # Editing marks the comment, notifies only new mentions, and needs current access.
    edited = eve.put(f"/comments/{reply['id']}", {"content": "Răspuns pentru @th_dan și @th_bob"})
    assert edited["edited_at"] and inbox(bob, "mentions") == [("mention", "th_eve"), ("mention", "th_ana")]
    same = eve.put(f"/comments/{reply['id']}", {"content": "Răspuns pentru @th_dan și @th_bob"})
    assert same["edited_at"] == edited["edited_at"]
    bob.put(f"/comments/{reply['id']}", {"content": "x"}, 403)
    ana.put("/users/me/privacy", {"is_private": True})
    eve.put(f"/comments/{reply['id']}", {"content": "fără acces"}, 403)
    for route in (f"/comments/{root['id']}/replies", path + "/comments"):
        eve.get(route, 403)
    ana.put("/users/me/privacy", {"is_private": False})

    # Post authors moderate their own threads; strangers cannot.
    dan.delete(f"/comments/{root['id']}", expected=403)
    ana.delete(f"/comments/{root['id']}")
    assert ana.get(path)["comments_count"] == 1
    assert stack.sql(f"SELECT COUNT(*) FROM comments WHERE post_id='{post['id']}'") == "1"
    assert ("post_comment", "th_bob") not in inbox(ana) and ("post_comment", "th_eve") in inbox(ana)
    assert inbox(dan) == []

    # Deleting an account removes its threads and keeps every counter exact.
    root = bob.post(path + "/comments", {"content": "Rădăcină"})
    kept = eve.post(path + "/comments", {"content": "Rămâne"})
    eve.post(path + "/comments", {"content": "Dispare cu firul", "parent_id": root["id"]})
    bob.post(f"/comments/{kept['id']}/like")
    bob.delete("/users/me", {"password": PASSWORD, "confirmation": "STERGE CONTUL"})
    assert ana.get(path)["comments_count"] == 2
    assert [item["likes_count"] for item in ana.get(path + "/comments") if item["id"] == kept["id"]] == [0]


def check_posts(stack):
    ana, bob, eve = (stack.member(f"po_{name}") for name in ("ana", "bob", "eve"))
    guest = stack.anonymous()
    bob.put("/users/me/profile", {"profile_details": {"display_name": "Bob Țurcan", "pronouns": None, "location": None, "website_url": None}})

    # Polls: hidden results, one vote, author view, closing.
    for poll in ({"options": ["Da"], "duration_hours": 24}, {"options": ["Da", "DA"], "duration_hours": 24},
                 {"options": ["Da", "Nu"], "duration_hours": 0}, {"options": ["a", "b", "c", "d", "e"], "duration_hours": 1}):
        ana.post("/posts", {"content": "sondaj", "poll": poll}, 400)
    post = ana.post("/posts", {"content": "Mergem? #weekend", "poll": {"options": ["Da", "Nu", "Poate"], "duration_hours": 24}})
    path = f"/posts/{post['id']}"
    assert post["poll"]["options"][0] == {"position": 0, "label": "Da", "votes": 0} and post["edited_at"] is None
    assert [option["votes"] for option in bob.get(path)["poll"]["options"]] == [None] * 3
    guest.post(path + "/poll/vote", {"position": 0}, 401)
    bob.post(path + "/poll/vote", {"position": 3}, 404)
    voted = bob.post(path + "/poll/vote", {"position": 1})
    assert voted["my_vote"] == 1 and voted["total_votes"] == 1 and [option["votes"] for option in voted["options"]] == [0, 1, 0]
    bob.post(path + "/poll/vote", {"position": 0}, 409)
    assert eve.get(path)["poll"]["options"][1]["votes"] is None and ana.get(path)["poll"]["options"][1]["votes"] == 1
    stack.sql(f"UPDATE post_polls SET ends_at=UTC_TIMESTAMP(6)-INTERVAL 1 MINUTE WHERE post_id='{post['id']}'")
    eve.post(path + "/poll/vote", {"position": 0}, 410)
    assert guest.get(path)["poll"]["is_closed"] is True and guest.get(path)["poll"]["options"][1]["votes"] == 1

    # Reactions keep one row per person; the original like button still toggles.
    assert bob.put(path + "/reaction", {"reaction": "fire"})["my_reaction"] == "fire"
    eve.put(path + "/reaction", {"reaction": "fire"})
    changed = eve.put(path + "/reaction", {"reaction": "laugh"})
    assert changed["likes_count"] == 2 and changed["reactions"] == [{"reaction": "fire", "count": 1}, {"reaction": "laugh", "count": 1}]
    bob.put(path + "/reaction", {"reaction": "angry"}, 400)
    assert inbox(ana, "likes") == [("post_like", "po_eve"), ("post_like", "po_bob")]
    assert eve.post(path + "/like")["liked"] is False
    assert bob.delete(path + "/reaction") == {"liked": False, "likes_count": 0, "my_reaction": None, "reactions": []}
    bob.delete(path + "/reaction")
    assert inbox(ana, "likes") == [] and guest.get(path)["likes_count"] == 0
    assert eve.post(path + "/like")["my_reaction"] == "love"

    # Quotes follow the audience of the original.
    quote = bob.post("/posts", {"content": "De citit", "quoted_post_id": post["id"]})
    assert quote["quoted"]["id"] == post["id"] and quote["quoted"]["username"] == "po_ana"
    assert inbox(ana, "mentions") == [("post_quote", "po_bob")]
    shown = guest.get(f"/posts/{quote['id']}")
    assert shown["user"]["display_name"] == "Bob Țurcan" and shown["quoted"]["content"].startswith("Mergem?")
    ana.put("/users/me/privacy", {"is_private": True})
    hidden = guest.get(f"/posts/{quote['id']}")
    assert hidden["quoted"] is None and hidden["quote_unavailable"] is True and "Mergem" not in str(hidden)
    ana.put(f"/users/{eve.id}/follow")
    eve.put(f"/users/{ana.id}/follow")
    ana.put(f"/users/me/follow-requests/{eve.id}")
    eve.post("/posts", {"content": "x", "quoted_post_id": post["id"]}, 403)
    bob.post("/posts", {"content": "x", "quoted_post_id": post["id"]}, 404)
    ana.post("/posts", {"content": "Mă citez", "quoted_post_id": post["id"]})
    # A mention from a private account reaches only people who may open the post.
    ana.post("/posts", {"content": "Doar pentru cercul meu: @po_eve @po_bob"})
    assert ("mention", "po_ana") in inbox(eve) and ("mention", "po_ana") not in inbox(bob)
    ana.put("/users/me/privacy", {"is_private": False})
    ana.delete(path)
    gone = guest.get(f"/posts/{quote['id']}")
    assert gone["quoted"] is None and gone["quote_unavailable"] is False

    # Edits are marked and re-index hashtags without a new trend.
    edited = bob.put(f"/posts/{quote['id']}", {"content": "De recitit #Mașină #masina #weekend"})
    assert edited["edited_at"] and stack.sql(f"SELECT COUNT(*) FROM post_hashtags WHERE post_id='{quote['id']}'") == "2"
    assert [item["id"] for item in eve.get("/search?q=%23masin%C4%83")["posts"]] == [quote["id"]]
    assert eve.get("/search?q=%23masin")["posts"] == []
    assert [item["username"] for item in eve.get("/search?q=turcan")["users"]] == ["po_bob"]
    bob.post("/posts", {"content": "O sută la 100% în mașină"})
    assert len(eve.get("/search?q=in%20masina")["posts"]) == 1 and len(eve.get("/search?q=100%25")["posts"]) == 1
    assert eve.get("/search?q=1%25%25%25")["posts"] == [] and eve.get("/search?q=su_a")["posts"] == []

    exported = eve.post("/users/me/export", {"password": PASSWORD})
    assert exported["counts"]["poll_votes"] == 0 and exported["poll_options"] == []


def check_explore(stack):
    ana, bob, eve, zed = (stack.member(f"ex_{name}") for name in ("ana", "bob", "eve", "zed"))
    guest = stack.anonymous()
    for member, text in ((ana, "#rust e rapid"), (bob, "#Rust și #vite"), (eve, "#vite"), (eve, "#vite iar"), (eve, "#vite din nou")):
        member.post("/posts", {"content": text})
    tags = guest.get("/explore/tags")
    assert [(item["tag"], item["posts_count"]) for item in tags] == [("vite", 4), ("rust", 2)]
    zed.put("/users/me/privacy", {"is_private": True})
    secret = zed.post("/posts", {"content": "#ascuns"})
    ana.post("/posts", {"content": "obișnuită"})
    popular = bob.post("/posts", {"content": "apreciată"})
    for member in (ana, eve, zed):
        member.post(f"/posts/{popular['id']}/like")
    assert "ascuns" not in str(guest.get("/explore/tags")) + str(guest.get("/explore/posts"))
    assert guest.get("/explore/posts")[0]["id"] == popular["id"]
    guest.get("/explore/posts?limit=51", 400)

    # Suggestions rank friends of friends first and drop known or blocked people.
    ana.put(f"/users/{bob.id}/follow")
    bob.put(f"/users/{eve.id}/follow")
    people = ana.get("/users/suggestions")
    assert people[0]["username"] == "ex_eve" and people[0]["mutual_count"] == 1
    assert {"ex_ana", "ex_bob"}.isdisjoint(person["username"] for person in people)
    eve.put(f"/users/{ana.id}/block")
    assert all(person["username"] != "ex_eve" for person in ana.get("/users/suggestions"))
    assert ana.get("/users/lookup?q=ex_e") == []
    ana.get("/users/by-username/ex_eve", 404)
    assert [person["username"] for person in ana.get("/users/lookup?q=@ex_")] == ["ex_bob", "ex_zed"]
    assert ana.get("/users/lookup?q=%25") == [] and ana.get("/users/lookup?q=e_") == []
    for route in ("/users/suggestions", "/users/lookup?q=a"):
        guest.get(route, 401)
    assert guest.get("/users/by-username/EX_BOB")["id"] == bob.id
    private = guest.get("/users/by-username/ex_zed")
    assert private["can_view_content"] is False and secret["id"] not in str(private)


def check_indexing(stack):
    """Search engines may index only what a public, unsuspended author opted into."""
    ana, bob = stack.member("ix_ana"), stack.member("ix_bob")
    guest = stack.anonymous()
    page = lambda path, expected=200: guest.request("GET", path, expected=expected, raw=True)
    robots = lambda path, expected=200: (page(path, expected), guest.headers["X-Robots-Tag"])[1]
    plain = ana.post("/posts", {"content": "<b>Salut</b> tuturor"})["id"]
    warned = ana.post("/posts", {"content": "detalii", "content_warning": "Subiect sensibil"})["id"]
    other = bob.post("/posts", {"content": "fără acord"})["id"]
    addresses = (f"/profile/{ana.id}", f"/post/{plain}")

    assert ana.get("/users/me/search-indexing") == {"search_indexing": False}
    assert all("noindex" in robots(path) and "noindex" in page(path) for path in addresses)
    assert ana.id not in page("/sitemap-community.xml")

    assert ana.put("/users/me/search-indexing", {"search_indexing": True}) == {"search_indexing": True}
    assert ana.get("/users/me/message-policy") == {"message_policy": "everyone"}
    assert all(robots(path).startswith("index") and "noindex" not in page(path) for path in addresses)
    assert "&lt;b&gt;Salut" in page(f"/post/{plain}") and "<b>Salut" not in page(f"/post/{plain}")
    assert "noindex" in robots(f"/post/{warned}") and "noindex" in robots(f"/post/{other}")
    sitemap = page("/sitemap-community.xml")
    assert guest.headers["Content-Type"].startswith("application/xml")
    assert all(f"https://media.micutu.com{path}</loc>" in sitemap for path in addresses)
    assert warned not in sitemap and other not in sitemap and bob.id not in sitemap

    until = "UTC_TIMESTAMP() + INTERVAL 1 DAY"
    stack.sql("INSERT INTO moderation_notices (id,user_id,report_reference,target_type,reason,message,suspended_until,created_at) "
              f"VALUES (UUID(),'{ana.id}',UUID(),'user','spam','x',{until},UTC_TIMESTAMP())")
    assert "noindex" in robots(addresses[0]) and ana.id not in page("/sitemap-community.xml")
    stack.sql(f"DELETE FROM moderation_notices WHERE user_id='{ana.id}'")
    ana.put("/users/me/privacy", {"is_private": True})
    assert "noindex" in robots(addresses[0]) and "noindex" in robots(addresses[1], 404)
    assert plain not in page("/sitemap-community.xml")
    ana.put("/users/me/privacy", {"is_private": False})
    ana.put("/users/me/search-indexing", {"search_indexing": False})
    assert "noindex" in robots(addresses[1]) and plain not in page("/sitemap-community.xml")
    ana.put("/users/me/search-indexing", {"search_indexing": "da"}, 422)
    guest.get("/users/me/search-indexing", 401)

    # Missing addresses answer with the application and a real 404.
    for path in ("/post/nu-exista", f"/profile/{'0' * 8}-0000-4000-8000-{'0' * 12}", "/u/nimeni"):
        assert "indisponibil" in page(path, 404) and "noindex" in guest.headers["X-Robots-Tag"]
    opener = urllib.request.build_opener(NoRedirect)
    try:
        opener.open(stack.base + "/u/IX_ANA", timeout=10)
        raise AssertionError("username address did not redirect")
    except urllib.error.HTTPError as redirect:
        assert redirect.status == 307 and redirect.headers["Location"] == f"/profile/{ana.id}"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_arguments):
        return None


def totp(secret, step):
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[19] & 15
    return f"{(struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1_000_000:06}"


def check_two_factor(stack):
    ana, other = stack.member("tf_ana"), stack.member("tf_other")
    guest = stack.anonymous()
    guest.get("/auth/two-factor", 401)
    assert ana.get("/auth/two-factor") == {"available": True, "enabled": False, "recovery_codes_left": 0}
    ana.post("/auth/two-factor/setup", {"password": "greșită"}, 401)
    ana.post("/auth/two-factor/enable", {"code": "123456"}, 409)
    ana.post("/auth/two-factor/setup", {"password": PASSWORD})
    setup = ana.post("/auth/two-factor/setup", {"password": PASSWORD})
    secret = setup["secret"]
    assert setup["uri"].startswith("otpauth://totp/Media:tf_ana?secret=" + secret) and setup["qr"]["path"].startswith("M")
    stored = stack.sql(f"SELECT HEX(secret_ciphertext) FROM two_factor_credentials WHERE user_id='{ana.id}'")
    assert base64.b32decode(secret).hex().upper() not in stored

    login = lambda code=None, expected=200, client=None: (client or stack.anonymous()).post(
        "/auth/login", {"email": "tf_ana@example.invalid", "password": PASSWORD, **({"code": code} if code else {})}, expected)
    # An unconfirmed enrolment changes nothing at sign-in.
    second = Client(stack)
    assert "user" in login(client=second)
    ana.post("/auth/two-factor/enable", {"code": "000000"}, 422)
    step = int(time.time()) // 30
    codes = ana.post("/auth/two-factor/enable", {"code": totp(secret, step - 1)})["recovery_codes"]
    assert len(set(codes)) == 10
    ana.get("/auth/me")
    second.get("/auth/me", 401)
    ana.post("/auth/two-factor/setup", {"password": PASSWORD}, 409)

    pending = Client(stack)
    assert login(client=pending) == {"two_factor_required": True} and pending.cookie is None
    login(totp(secret, step - 1), 422)  # already used while enabling
    login(totp(secret, step + 40), 422)
    login(totp(secret, step))
    login(totp(secret, step), 422)
    login(codes[0].lower())
    login(codes[0], 422)
    assert ana.get("/auth/two-factor")["recovery_codes_left"] == 9
    # One code cannot be spent twice by parallel requests.
    results = []
    def race():
        client = stack.anonymous()
        client.post("/auth/login", {"email": "tf_ana@example.invalid", "password": PASSWORD, "code": codes[1]}, (200, 422))
        results.append(client.status)
    threads = [threading.Thread(target=race) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == [200, 422, 422, 422], results

    # Ciphertext is bound to the account it was created for.
    other.post("/auth/two-factor/setup", {"password": PASSWORD})
    stack.sql(f"UPDATE two_factor_credentials t, (SELECT secret_ciphertext c FROM two_factor_credentials WHERE user_id='{ana.id}') a SET t.secret_ciphertext=a.c WHERE t.user_id='{other.id}'")
    other.post("/auth/two-factor/enable", {"code": totp(secret, step + 1)}, 500)

    replaced = ana.post("/auth/two-factor/recovery-codes", {"password": PASSWORD, "code": codes[2]})["recovery_codes"]
    login(codes[3], 422)
    exported = ana.post("/users/me/export", {"password": PASSWORD})
    assert exported["two_factor"]["recovery_codes_left"] == 10
    assert secret not in str(exported) and replaced[0] not in str(exported)
    # A correct password does not reset the budget for guessing the second factor.
    stack_failures = 0
    for _ in range(25):
        guesser = stack.anonymous()
        guesser.post("/auth/login", {"email": "tf_ana@example.invalid", "password": PASSWORD, "code": "000000"}, (422, 429))
        stack_failures += guesser.status == 422
    assert stack_failures < 20
    ana.delete("/auth/two-factor", {"password": PASSWORD, "code": replaced[0]}, 429)


def check_two_factor_disable(stack):
    ana = stack.member("td_ana")
    secret = ana.post("/auth/two-factor/setup", {"password": PASSWORD})["secret"]
    step = int(time.time()) // 30
    codes = ana.post("/auth/two-factor/enable", {"code": totp(secret, step)})["recovery_codes"]
    ana.delete("/auth/two-factor", {"password": "greșită", "code": codes[0]}, 401)
    ana.delete("/auth/two-factor", {"password": PASSWORD, "code": "000000"}, 422)
    ana.delete("/auth/two-factor", {"password": PASSWORD, "code": codes[0]})
    assert ana.get("/auth/two-factor")["enabled"] is False
    assert "user" in stack.anonymous().post("/auth/login", {"email": "td_ana@example.invalid", "password": PASSWORD})
    assert stack.sql(f"SELECT COUNT(*) FROM two_factor_recovery_codes WHERE user_id='{ana.id}'") == "0"


def check_enforcement(stack):
    mod, second, admin, bad, good = (stack.member(f"en_{name}") for name in ("mod", "second", "admin", "bad", "good"))
    for member, role in ((mod, "moderator"), (second, "moderator"), (admin, "admin")):
        stack.sql(f"UPDATE users SET role='{role}' WHERE id='{member.id}'")
    post = bad.post("/posts", {"content": "conținut abuziv"})
    fine = good.post("/posts", {"content": "normal"})
    comment = bad.post(f"/posts/{fine['id']}/comments", {"content": "insultă"})
    good.post(f"/posts/{fine['id']}/comments", {"content": "răspuns", "parent_id": comment["id"]})

    def report(kind, target, reporter=good):
        reporter.post("/reports", {"target_type": kind, "target_id": target, "reason": "harassment", "details": None}, (200, 201))
        return stack.sql(f"SELECT id FROM content_reports WHERE target_key='{kind}:{target}' AND status='open'").splitlines()[0]

    def decide(moderator, identifier, expected=200, claim=True, **changes):
        if claim:
            moderator.put(f"/moderation/reports/{identifier}/claim", {"password": PASSWORD})
        return moderator.put(f"/moderation/reports/{identifier}/decision",
                              {"password": PASSWORD, "decision": "resolved", "note": "intern", **changes}, expected)

    first = report("comment", comment["id"])
    for enforcement in ({"remove_content": True}, {"suspend_days": 0, "message": "x"}, {"suspend_days": 400, "message": "x"}):
        mod.put(f"/moderation/reports/{first}/claim", {"password": PASSWORD})
        decide(mod, first, 400, claim=False, enforcement=enforcement)
    decide(mod, first, 400, claim=False, decision="dismissed", enforcement={"message": "x"})
    decide(mod, first, claim=False, enforcement={"remove_content": True, "message": "Fără insulte"})
    assert good.get(f"/posts/{fine['id']}")["comments_count"] == 0
    assert bad.get("/auth/me")["unseen_notices"] == 1 and bad.get("/auth/me")["suspended_until"] is None
    notice = bad.get("/users/me/notices")[0]
    assert notice["content_removed"] is True and notice["message"] == "Fără insulte" and "intern" not in str(notice)
    assert "moderator" not in str(notice) and bad.get("/auth/me")["unseen_notices"] == 0

    decide(mod, report("post", post["id"]), enforcement={"remove_content": True, "suspend_days": 7, "message": "Pauză"})
    good.get(f"/posts/{post['id']}", 404)
    assert bad.get("/auth/me")["suspended_until"]
    for call in (lambda: bad.post("/posts", {"content": "x"}, 403), lambda: bad.post(f"/posts/{fine['id']}/like", {}, 403),
                 lambda: bad.post("/messages", {"receiver_id": good.id, "content": "x"}, 403),
                 lambda: bad.put(f"/users/{good.id}/follow", expected=403), lambda: bad.put("/users/me/profile", {"bio": "x"}, 403)):
        call()
    bad.put(f"/users/{good.id}/mute")
    bad.get("/posts")
    assert len(bad.post("/users/me/export", {"password": PASSWORD})["moderation_notices"]) == 2
    good.post(f"/posts/{fine['id']}/like")

    # Appeals: once, by the affected person, decided by someone else or an admin.
    notice = next(item for item in bad.get("/users/me/notices") if item["suspended_until"])
    good.post(f"/users/me/notices/{notice['id']}/appeal", {"text": "x"}, 404)
    bad.post(f"/users/me/notices/{notice['id']}/appeal", {"text": " "}, 400)
    bad.post(f"/users/me/notices/{notice['id']}/appeal", {"text": "A fost o neînțelegere"})
    bad.post(f"/users/me/notices/{notice['id']}/appeal", {"text": "încă una"}, 409)
    good.get("/moderation/appeals", 403)
    assert mod.get("/moderation/appeals")[0]["decided_by_me"] is True
    decision = {"password": PASSWORD, "accept": True, "note": "Acceptată"}
    mod.put(f"/moderation/appeals/{notice['id']}/decision", decision, 403)
    second.put(f"/moderation/appeals/{notice['id']}/decision", {**decision, "password": "greșită"}, 401)
    second.put(f"/moderation/appeals/{notice['id']}/decision", decision)
    second.put(f"/moderation/appeals/{notice['id']}/decision", decision, 409)
    bad.post("/posts", {"content": "am revenit"})
    assert bad.get("/users/me/notices")[0]["appeal_note"] == "Acceptată"

    # Staff can be sanctioned only by an administrator, administrators by nobody.
    target = report("user", second.id)
    decide(mod, target, 403, enforcement={"suspend_days": 1, "message": "x"})
    assert stack.sql(f"SELECT status FROM content_reports WHERE id='{target}'") == "reviewing"
    decide(admin, target, claim=False, enforcement={"suspend_days": 1, "message": "x"})
    decide(mod, report("user", admin.id), 403, enforcement={"message": "x"})
    actions = stack.sql("SELECT GROUP_CONCAT(DISTINCT action ORDER BY action) FROM moderation_audit_events")
    assert {"content_removed", "user_suspended", "appeal_accepted"} <= set(actions.split(","))


def check_lock_order(stack):
    """Concurrent likes, comments, follows and account deletion never deadlock."""
    members = [stack.member(f"lock_{index}") for index in range(6)]
    posts = [member.post("/posts", {"content": f"postare {member.name}"})["id"] for member in members]
    problems = []

    def work(member, offset):
        for step in range(18):
            post = posts[(offset + step) % len(posts)]
            target = members[(offset + step) % len(members)]
            for call in (lambda: member.post(f"/posts/{post}/like", {}, (200, 401, 404)),
                         lambda: member.post(f"/posts/{post}/save", {}, (200, 401, 404)),
                         lambda: step % 6 == 0 and member.post(f"/posts/{post}/comments", {"content": f"@{target.name} @lock_0 salut"}, (200, 401, 404)),
                         lambda: target is not member and member.put(f"/users/{target.id}/follow", expected=(200, 401, 404))):
                try:
                    call()
                except AssertionError as error:
                    problems.append(str(error))
        if offset >= 4:
            try:
                member.delete("/users/me", {"password": PASSWORD, "confirmation": "STERGE CONTUL"})
            except AssertionError as error:
                problems.append(str(error))

    threads = [threading.Thread(target=work, args=(member, index)) for index, member in enumerate(members)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(40)
    assert not problems, problems[:3]
    drift = stack.sql("SELECT COUNT(*) FROM posts p WHERE likes_count<>(SELECT COUNT(*) FROM likes l WHERE l.post_id=p.id)")
    assert drift == "0", "like counters drifted"
    drift = stack.sql("SELECT COUNT(*) FROM posts p WHERE comments_count<>(SELECT COUNT(*) FROM comments c WHERE c.post_id=p.id)")
    assert drift == "0", "comment counters drifted"


CHECKS = [
    check_messages, check_events, check_identity, check_threads, check_posts, check_explore, check_indexing, check_lock_order,
    check_two_factor, check_two_factor_disable, check_enforcement,
]


def main():
    selected = [check for check in CHECKS if len(sys.argv) < 2 or check.__name__.removeprefix("check_") in sys.argv[1:]]
    for check in selected:
        # Counts and rankings are global, so every check gets its own database.
        with disposable_stack() as stack:
            started = time.monotonic()
            try:
                check(stack)
            except BaseException:
                errors = [line for line in stack.logs().splitlines() if '"ERROR"' in line and "delivery failed" not in line]
                print("\n".join(line[:400] for line in errors[-6:]), file=sys.stderr)
                raise
            print(f"{check.__name__}={stack.checks}; passed; {time.monotonic() - started:.1f}s", flush=True)
            # Open event streams must not hold the process during a restart.
            started = time.monotonic()
            stack.process.terminate()
            stack.process.wait(timeout=15)
            assert time.monotonic() - started < 10
    print("disposable_stacks=removed")


if __name__ == "__main__":
    main()

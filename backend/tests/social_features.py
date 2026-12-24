#!/usr/bin/env python3
"""HTTP checks for member-facing features, on a disposable database and API."""
import sys
import threading
import time
import urllib.error
import urllib.request

from stack import Client, disposable_stack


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

    from stack import PASSWORD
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


CHECKS = [check_messages, check_events]


def main():
    selected = [check for check in CHECKS if len(sys.argv) < 2 or check.__name__.removeprefix("check_") in sys.argv[1:]]
    with disposable_stack() as stack:
        try:
            for check in selected:
                before, started = stack.checks, time.monotonic()
                check(stack)
                print(f"{check.__name__}={stack.checks - before}; passed; {time.monotonic() - started:.1f}s", flush=True)
        except BaseException:
            print(stack.logs()[-2500:], file=sys.stderr)
            raise
        # Streams must not hold the process open during a restart.
        holder = Client(stack)
        started = time.monotonic()
        stack.process.terminate()
        stack.process.wait(timeout=15)
        assert time.monotonic() - started < 10 and holder is not None
    print("disposable_stack=removed")


if __name__ == "__main__":
    main()

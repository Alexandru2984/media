"""Inbox filtering and mutation boundaries in the disposable HTTP harness."""
import json
import urllib.error
import urllib.request
import uuid


def check_notification_inbox(base, ids, tokens, sql, database):
    checks = 0

    def request(method, path, viewer="public", expected=200, origin="http://127.0.0.1:3005"):
        nonlocal checks
        headers = {"Origin": origin}
        if viewer:
            headers["Cookie"] = f"media_session={tokens[viewer]}"
        req = urllib.request.Request(base+"/api"+path, method=method, headers=headers)
        try:
            response = urllib.request.urlopen(req, timeout=10)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read()
            assert response.status == expected, f"inbox {method} {path}: {response.status} != {expected}: {body[:100]}"
            assert response.headers.get("Cache-Control") == "private, no-store"
            value = json.loads(body) if body else None
        checks += 1
        return value

    public, actor = ids["public"], ids["follower"]
    post = str(uuid.uuid4())
    sql(f"DELETE FROM notifications; INSERT INTO posts (id,user_id,content) VALUES ('{post}','{public}','Inbox fixture')", database)
    kinds = ["follow_request", "follow_accepted", "new_follower", "post_like", "post_comment"]
    records = []
    for index in range(26):
        key = str(uuid.uuid4())
        kind = kinds[index % len(kinds)]
        read = index % 3 == 0
        post_value = f"'{post}'" if kind.startswith("post_") else "NULL"
        read_value = "UTC_TIMESTAMP(6)" if read else "NULL"
        sql(f"INSERT INTO notifications (id,recipient_id,actor_id,kind,post_id,event_key,read_at,created_at) VALUES ('{key}','{public}','{actor}','{kind}',{post_value},'{key}',{read_value},DATE_SUB(UTC_TIMESTAMP(6),INTERVAL {index} SECOND))", database)
        records.append({"id": key, "kind": kind, "is_read": read})
    # A different recipient's notification must never enter the inbox/bulk write.
    foreign = str(uuid.uuid4())
    sql(f"INSERT INTO notifications (id,recipient_id,actor_id,kind,event_key) VALUES ('{foreign}','{ids['outsider']}','{actor}','new_follower','foreign')", database)
    for path in ["/notifications", "/notifications?status=unread&category=likes", "/notifications/unread-count"]:
        request("GET", path, viewer=None, expected=401)
    first = request("GET", "/notifications")
    assert [row["id"] for row in first] == [row["id"] for row in records[:20]]
    assert [row["id"] for row in request("GET", "/notifications?offset=20")] == [row["id"] for row in records[20:]]
    assert request("GET", "/notifications/unread-count")["count"] == 17
    categories = {"all": kinds, "follows": kinds[:3], "likes": ["post_like"], "comments": ["post_comment"]}
    for status in ["all", "unread", "read"]:
        for category, selected in categories.items():
            expected = [row for row in records if row["kind"] in selected and (status == "all" or row["is_read"] == (status == "read"))]
            result = request("GET", f"/notifications?limit=50&status={status}&category={category}")
            assert [row["id"] for row in result] == [row["id"] for row in expected]
            assert all(row["actor"]["id"] == actor for row in result)
            assert all(row["post_id"] == post for row in result if row["kind"].startswith("post_"))
    for query in ["status=nope", "status=", "category=post_like", "category=ALL", "status=unread%20OR%201=1", "limit=0", "limit=51", "offset=-1", "offset=501"]:
        request("GET", "/notifications?"+query, expected=400)
    assert request("GET", "/notifications?offset=500") == []
    row_id = records[1]["id"]
    for verb in ["read", "unread"]:
        request("PUT", f"/notifications/{row_id}/{verb}", viewer=None, expected=401)
        request("PUT", f"/notifications/{row_id}/{verb}", origin="https://untrusted.invalid", expected=403)
        request("PUT", f"/notifications/{foreign}/{verb}", expected=404)
        request("PUT", f"/notifications/not-a-uuid/{verb}", expected=400)
        for _ in range(2):
            assert request("PUT", f"/notifications/{row_id}/{verb}")["read"] == (verb == "read")
        assert request("GET", "/notifications/unread-count")["count"] == (16 if verb == "read" else 17)
    for direction in ["mute", "outgoing-block", "incoming-block"]:
        if direction == "mute":
            sql(f"INSERT INTO user_mutes (muter_id,muted_id) VALUES ('{public}','{actor}')", database)
        else:
            blocker, blocked = (public, actor) if direction == "outgoing-block" else (actor, public)
            sql(f"INSERT INTO user_blocks (blocker_id,blocked_id) VALUES ('{blocker}','{blocked}')", database)
        assert request("GET", "/notifications") == []
        assert request("GET", "/notifications?status=unread&category=follows") == []
        assert request("GET", "/notifications/unread-count")["count"] == 0
        for verb in ["read", "unread"]:
            request("PUT", f"/notifications/{row_id}/{verb}", expected=404)
        assert request("PUT", "/notifications/read-all")["updated"] == 0
        assert sql(f"SELECT COUNT(*) FROM notifications WHERE recipient_id='{public}' AND read_at IS NULL", database) == "17"
        if direction == "mute":
            sql(f"DELETE FROM user_mutes WHERE muter_id='{public}' AND muted_id='{actor}'", database)
        else:
            sql(f"DELETE FROM user_blocks WHERE blocker_id='{blocker}' AND blocked_id='{blocked}'", database)
    request("PUT", "/notifications/read-all", viewer=None, expected=401)
    request("PUT", "/notifications/read-all", origin="https://untrusted.invalid", expected=403)
    assert request("PUT", "/notifications/read-all")["updated"] == 17
    assert request("PUT", "/notifications/read-all")["updated"] == 0
    assert request("GET", "/notifications/unread-count")["count"] == 0
    assert sql(f"SELECT read_at IS NULL FROM notifications WHERE id='{foreign}'", database) == "1"
    request("DELETE", f"/notifications/{foreign}", expected=404)
    request("DELETE", f"/notifications/{row_id}")
    request("DELETE", f"/notifications/{row_id}", expected=404)
    request("PUT", f"/notifications/{row_id}/unread", expected=404)
    # New interactions still use the existing event key/upsert and opt-out rules.
    request("POST", f"/posts/{post}/like", viewer="follower")
    assert request("GET", "/notifications?status=unread&category=likes")[0]["actor"]["id"] == actor
    request("POST", f"/posts/{post}/like", viewer="follower")
    assert request("GET", "/notifications?status=unread&category=likes") == []
    sql(f"DELETE FROM posts WHERE id='{post}'; DELETE FROM notifications", database)
    print(f"notification_inbox_checks={checks}; passed; filters, pagination, ownership, origins, idempotence, block/mute parity and real like events")

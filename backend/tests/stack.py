#!/usr/bin/env python3
"""Disposable MariaDB + API stack shared by the HTTP and browser suites.

Needs a MariaDB administrator (socket root, or client defaults in CI). Only a
randomly named database/user and a temporary upload tree are created, and both
are removed on exit. No production environment file or upload path is read.

`python3 stack.py --serve PORT --origin URL [--seed]` keeps the stack running for
browser checks until it is interrupted.
"""
import argparse
import contextlib
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

from demo_data import seed

REPOSITORY = Path(__file__).resolve().parents[2]
DEFAULT_ORIGIN = "http://127.0.0.1:3005"
PASSWORD = "Fraza lunga de test 2026"


def binary_directory():
    return Path(os.environ.get("MEDIA_TEST_BINARY_DIR", REPOSITORY / "backend/target/release"))


def admin_sql(statement, database=None):
    command = ["mariadb", "--batch", "--skip-column-names"] + ([database] if database else [])
    result = subprocess.run(command, input=statement, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError("Disposable database operation failed: " + result.stderr.strip()[:300])
    return result.stdout.strip()


class Client:
    """One browser-like account session against the disposable API."""

    def __init__(self, stack, name=None):
        self.stack, self.name, self.cookie, self.user = stack, name, None, None

    def request(self, method, path, payload=None, expected=200, origin=None, headers=None, raw=False, upload=None):
        request_headers = {"Origin": origin or self.stack.origin, **(headers or {})}
        if self.cookie:
            request_headers["Cookie"] = self.cookie
        data = None
        if payload is not None:
            data = json.dumps(payload).encode()
            request_headers["Content-Type"] = "application/json"
        elif upload:
            data, request_headers["Content-Type"] = upload
        request = urllib.request.Request(self.stack.base + path, method=method, data=data, headers=request_headers)
        try:
            response = urllib.request.urlopen(request, timeout=15)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read()
            allowed = expected if isinstance(expected, (tuple, set, list)) else (expected,)
            assert response.status in allowed, f"{method} {path}: {response.status} not in {allowed}: {body[:200]!r}"
            self.stack.checks += 1
            self.status, self.headers = response.status, response.headers
            for cookie in response.headers.get_all("Set-Cookie") or []:
                self.cookie = cookie.split(";", 1)[0]
            if raw:
                return body.decode()
            return json.loads(body) if body else None

    def get(self, path, expected=200, **options):
        return self.request("GET", "/api" + path, expected=expected, **options)

    def post(self, path, payload=None, expected=200, **options):
        return self.request("POST", "/api" + path, payload if payload is not None else {}, expected, **options)

    def upload(self, path, field, png, expected=200):
        boundary = "media-" + secrets.token_hex(12)
        body = (f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="image.png"\r\n'
                "Content-Type: image/png\r\n\r\n").encode() + png + f"\r\n--{boundary}--\r\n".encode()
        return self.request("POST", "/api" + path, expected=expected,
                            upload=(body, f"multipart/form-data; boundary={boundary}"))

    def put(self, path, payload=None, expected=200, **options):
        return self.request("PUT", "/api" + path, payload, expected, **options)

    def delete(self, path, payload=None, expected=200, **options):
        return self.request("DELETE", "/api" + path, payload, expected, **options)


class Stack:
    def __init__(self, base, origin, database, log):
        self.base, self.origin, self.database, self.log, self.checks = base, origin, database, log, 0

    def sql(self, statement):
        # Match the API session so UTC_TIMESTAMP() literals mean the same instant.
        return admin_sql("SET time_zone='+00:00';" + statement, self.database)

    def anonymous(self):
        return Client(self)

    def member(self, name, email=None):
        client = Client(self, name)
        result = client.post("/auth/register", {
            "username": name, "email": email or f"{name.lower()}@example.invalid", "password": PASSWORD,
        })
        client.user = result["user"]
        client.id = client.user["id"]
        return client

    def logs(self):
        self.log.flush()
        return Path(self.log.name).read_text(errors="replace")


@contextlib.contextmanager
def disposable_stack(port=None, origin=DEFAULT_ORIGIN, extra_environment=None):
    binaries = binary_directory()
    if not (binaries / "social-media-backend").is_file():
        raise SystemExit(f"Build the backend first; missing {binaries}/social-media-backend")
    suffix = secrets.token_hex(6)
    name, password = f"media_test_{suffix}", secrets.token_hex(24)
    process = None
    if port is None:
        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]
    try:
        admin_sql(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
        admin_sql(f"CREATE USER '{name}'@'127.0.0.1' IDENTIFIED BY '{password}'")
        admin_sql(f"GRANT ALL ON `{name}`.* TO '{name}'@'127.0.0.1'")
        with tempfile.TemporaryDirectory(prefix="media-stack-") as directory:
            root = Path(directory)
            for kind in ("posts", "avatars"):
                (root / "uploads" / kind).mkdir(parents=True)
            shell = root / "frontend-shell.html"
            built = REPOSITORY / "frontend/dist/index.html"
            shutil.copyfile(built if built.is_file() else REPOSITORY / "frontend/app/index.html", shell)
            environment = {
                "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
                "DATABASE_URL": f"mysql://{name}:{password}@127.0.0.1/{name}",
                "ENVIRONMENT": "test", "SERVER_HOST": "127.0.0.1", "SERVER_PORT": str(port),
                "CORS_ORIGIN": origin, "APP_URL_LOCAL": origin,
                "SMTP_SERVER": "smtp.example.invalid", "SMTP_USERNAME": "fixture", "SMTP_PASSWORD": "fixture",
                "FROM_EMAIL": "fixture@example.invalid", "UPLOAD_MAINTENANCE_ENABLED": "false",
                "ACCOUNT_SECRET_KEY": secrets.token_hex(32),
                "FRONTEND_SHELL_PATH": str(shell), **(extra_environment or {}),
            }
            applied = subprocess.run([str(binaries / "migrate"), "apply", name], cwd=root, env=environment, capture_output=True, text=True)
            if applied.returncode:
                raise RuntimeError("Isolated migration failed: " + applied.stderr[-1200:])
            with open(root / "api.log", "w") as log:
                process = subprocess.Popen([str(binaries / "social-media-backend")], cwd=root, env=environment, stdout=log, stderr=log)
                stack = Stack(f"http://127.0.0.1:{port}", origin, name, log)
                stack.root, stack.environment = root, environment
                for _ in range(150):
                    if process.poll() is not None:
                        raise RuntimeError("Disposable API exited during startup: " + stack.logs()[-1200:])
                    try:
                        with urllib.request.urlopen(stack.base + "/api/health/ready", timeout=1):
                            break
                    except (OSError, urllib.error.URLError):
                        time.sleep(0.1)
                else:
                    raise RuntimeError("Disposable API readiness timed out")
                stack.process = process
                yield stack
    finally:
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
        admin_sql(f"DROP DATABASE IF EXISTS `{name}`; DROP USER IF EXISTS '{name}'@'127.0.0.1'")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--serve", type=int, required=True, metavar="PORT")
    parser.add_argument("--origin", default=DEFAULT_ORIGIN)
    parser.add_argument("--seed", action="store_true")
    options = parser.parse_args()
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    with disposable_stack(options.serve, options.origin) as stack:
        if options.seed:
            people = seed(stack)
            print(f"demo accounts: {', '.join(member.name for member in people)}; "
                  f"email <name>@example.invalid, password: {PASSWORD}", flush=True)
        print(f"ready {stack.base}", flush=True)
        with contextlib.suppress(KeyboardInterrupt):
            stack.process.wait()


if __name__ == "__main__":
    main()

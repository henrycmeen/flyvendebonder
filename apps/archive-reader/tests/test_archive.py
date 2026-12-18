import hashlib
import json
import socket
import sqlite3
import threading
import time
from dataclasses import asdict, replace
from urllib.parse import urlsplit

import pytest
import uvicorn
from starlette.testclient import TestClient

from archive import SESSION, application, create_app
from prepare import inspect
from fixture import Provider, fixtures

ORIGIN = "https://reader.example.test"
IMAGE = {"Sec-Fetch-Dest": "image", "Sec-Fetch-Site": "same-origin"}
CATALOG = {"Sec-Fetch-Site": "same-origin", "X-Archive-Action": "photos"}
LOGOUT = {"Origin": ORIGIN, "X-Archive-Action": "logout"}


@pytest.fixture()
def setup(tmp_path):
    scope, digest, package = fixtures(tmp_path)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        provider = Provider(ORIGIN, f"http://127.0.0.1:{sock.getsockname()[1]}")
        server = uvicorn.Server(uvicorn.Config(provider.app, access_log=False, log_level="error", ws="none"))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(300):
                if server.started:
                    break
                time.sleep(0.01)
            assert server.started
            app = application(provider.policy(scope, digest), package)
            with TestClient(app, base_url=ORIGIN, follow_redirects=False) as client:
                yield client, provider, package
        finally:
            server.should_exit = True
            thread.join(5)


def begin(client, provider, user):
    response = client.get("/archive/login", headers={"Sec-Fetch-Site": "same-origin"})
    assert response.status_code == 303
    with TestClient(provider.app, base_url=provider.issuer, follow_redirects=False) as login:
        prompt = login.get(response.headers["location"])
        assert prompt.status_code == 200
        action = prompt.text.split('action="')[1].split('"')[0]
        choice = login.post(action, data={"user": user})
        assert choice.status_code == 303
        return choice.headers["location"]


def sign_in(client, provider, user):
    path = begin(client, provider, user)
    response = client.get(path)
    assert response.status_code == 303
    assert urlsplit(response.headers["location"]).fragment == "archive-ready"
    assert all(flag in response.headers["set-cookie"].lower() for flag in ["secure", "httponly", "samesite=strict"])
    assert client.get("/archive/session").json()["expires_in"] > 0
    return path


def test_two_identities_and_logout(setup):
    client, provider, _ = setup
    for url in ("/archive/photos", "/archive/images/unknown/view"):
        denied = client.get(url, headers={"Cookie": "admin_session=open; fb_admin=owner", **IMAGE})
        assert denied.status_code == 401 and not denied.content and "no-store" in denied.headers["cache-control"]
    assert client.get("/archive/login").status_code == 403
    assert client.get("/archive/photos?farm_id=2").status_code == 403
    assert client.get("/archive/session", headers={"Host": "other.test"}).status_code == 403
    previous = None
    for user in ("a", "b"):
        callback = sign_in(client, provider, user)
        assert client.get("/archive/photos").status_code == 403
        assert client.get("/archive/photos", headers={**CATALOG, "Sec-Fetch-Site": "cross-site"}).status_code == 403
        catalog = client.get("/archive/photos", headers=CATALOG)
        assert catalog.status_code == 200 and "private, no-store" in catalog.headers["cache-control"]
        assert len(catalog.json()) == 4
        assert all(set(row) == {"id", "day", "clock"} for row in catalog.json())
        assert [row["day"][:4] for row in catalog.json()] == ["2025", "2024", "2023", "2022"]
        assert not any(word in catalog.text for word in ["private-test-note", "sample-", "account-", "photos/web", "owner"])
        if previous:
            assert client.get(previous, headers=IMAGE).status_code == 404
        for row in catalog.json():
            for variant in ("thumb", "view"):
                url = "/archive/images/" + row["id"] + "/" + variant
                photo = client.get(url, headers=IMAGE)
                assert photo.status_code == 200 and photo.content[8:12] == b"WEBP"
                assert b"excluded-metadata" not in photo.content and b"EXIF" not in photo.content
                assert "no-store" in photo.headers["cache-control"]
                assert photo.headers["cross-origin-resource-policy"] == "same-origin"
        assert client.get(url).status_code == 404
        assert client.get(url, headers={**IMAGE, "Sec-Fetch-Site": "cross-site"}).status_code == 404
        assert client.get(url + "?property_id=2", headers=IMAGE).status_code == 403
        assert client.get(url.replace("/view", "/original"), headers=IMAGE).status_code == 404
        for path in ("/api/v1/admin/session", "/archive/admin", "/archive/catalog.json", "/archive/import", "/mcp"):
            assert client.get(path).status_code == 404
        for verb in ("POST", "PUT", "DELETE", "PATCH"):
            assert client.request(verb, url).status_code == 405
            assert client.request(verb, "/archive/photos").status_code == 405
        assert client.post("/archive/logout", headers={"Origin": "https://example.org"}).status_code == 403
        assert client.post("/archive/logout", headers={"Origin": ORIGIN}).status_code == 403
        old_cookie = client.cookies[SESSION]
        assert client.post("/archive/logout", headers=LOGOUT).status_code == 204
        assert client.get("/archive/session").json()["expires_in"] == 0
        assert client.get(url, headers={**IMAGE, "Cookie": SESSION + "=" + old_cookie}).status_code == 401
        assert client.get(callback).headers["location"].endswith("#archive-denied")
        assert client.get("/archive/photos").status_code == 401
        previous = url


def test_reject_other_identity_changed_state_and_untrusted_claims(setup):
    client, provider, _ = setup
    for claim in [{}, {"iss": "https://invalid.example"}, {"aud": "other-app"}, {"azp": "other-app"}, {"nonce": "different"},
                  {"exp": 1}, {"sub": "another-user"}, {"aud": ["demo", "unrelated"]}]:
        provider.claim_override = claim
        callback = begin(client, provider, "a" if claim else "c")
        assert client.get(callback).headers["location"].endswith("#archive-denied")
        assert client.get("/archive/photos").status_code == 401
    provider.claim_override = {}
    # An unregistered signing key must fail even when the claims and key ID look right.
    provider.wrong_signature = True
    callback = begin(client, provider, "a")
    assert client.get(callback).headers["location"].endswith("#archive-denied")
    assert client.get("/archive/photos", headers=CATALOG).status_code == 401
    provider.wrong_signature = False
    # An outstanding identity-provider response must not resurrect a signed-out browser.
    callback = begin(client, provider, "a")
    assert client.post("/archive/logout", headers=LOGOUT).status_code == 204
    assert client.get(callback).headers["location"].endswith("#archive-denied")
    callback = begin(client, provider, "a")
    assert client.get(callback + "&state=changed").headers["location"].endswith("#archive-denied")
    assert client.get(callback).headers["location"].endswith("#archive-denied")
    assert client.get("/archive/photos").status_code == 401


def test_scope_revocation_and_tampering(setup, tmp_path, monkeypatch):
    client, provider, package = setup
    raw = json.loads((package / "catalog.json").read_bytes())
    policy = provider.policy({"approved_digest": raw["scope"]}, "0" * 64)
    with pytest.raises(ValueError):
        application(policy, package)
    good = replace(policy, catalog_digest=hashlib.sha256((package / "catalog.json").read_bytes()).hexdigest())
    for invalid in [replace(good, scope_digest="0" * 64), replace(good, subjects=["a", "a"]),
                    replace(good, subjects=["a", "b", "c"]), replace(good, subjects="ab")]:
        with pytest.raises(ValueError):
            application(invalid, package)
    # The actual service must refuse the loopback issuer and unsafe permissions.
    config = tmp_path / "policy.json"
    monkeypatch.setenv("FB_ARCHIVE_POLICY", str(config))
    monkeypatch.setenv("FB_ARCHIVE_PACKAGE", str(package))
    config.write_text(json.dumps(asdict(good)))
    config.chmod(0o600)
    with pytest.raises(ValueError):
        create_app()
    config.write_text(json.dumps(asdict(good)).replace(provider.issuer, "https://issuer.example.test"))
    config.chmod(0o644)
    with pytest.raises(ValueError):
        create_app()
    config.chmod(0o600)
    with TestClient(create_app(), base_url=ORIGIN, follow_redirects=False) as anonymous:
        assert anonymous.get("/archive/photos", headers=CATALOG).status_code == 401
    db = tmp_path / "test.sqlite"
    with pytest.raises(ValueError):
        inspect(db, dict(farm_id=1, owner_id=4, property_ids=[10, 11, 13]))
    with sqlite3.connect(db) as conn:
        conn.execute("UPDATE farm_memberships SET status='revoked' WHERE farm_id=1")
    conn.close()
    with pytest.raises(ValueError):
        inspect(db, dict(farm_id=1, owner_id=4, property_ids=[10, 11]))
    sign_in(client, provider, "b")
    row = client.get("/archive/photos", headers=CATALOG).json()[0]
    (package / (raw["photos"][0]["view"] + ".webp")).write_bytes(b"replacement")
    assert client.get("/archive/images/" + row["id"] + "/view", headers=IMAGE).status_code == 404

from __future__ import annotations

import http.client
import os
import shutil
import socket
import subprocess
import time
from pathlib import Path

import pytest


SNIPPET = Path(__file__).resolve().parents[3] / "scripts/caddy/flyvendebonder.Caddyfile.snippet"


def test_photo_asset_cache_headers_stay_private_at_proxy() -> None:
    config = SNIPPET.read_text(encoding="utf-8")
    assert 'Cache-Control "public,' not in config
    assert 'Cache-Control "private, no-store"' in config
    assert config.count("reverse_proxy") == 1
    assert 'rewrite /api/v1/health' in config
    assert '/api/v1/assets/' not in config


@pytest.mark.skipif(not shutil.which("caddy"), reason="Requires the deployment host's Caddy binary")
def test_public_site_serves_only_the_reader_and_reviewed_files(tmp_path):
    web = tmp_path / "srv/www/flyvendebonder/app"
    data = tmp_path / "srv/apps/flyvendebonder/published/current"
    (web / "reader").mkdir(parents=True)
    (web / "dev-overlays").mkdir()
    data.mkdir(parents=True)
    (web / "index.html").write_text("private app")
    (web / "reader/index.html").write_text("reader")
    (web / "reader/private.json").write_text("not for download")
    (web / "dev-overlays/private.webp").write_text("not reviewed")
    (data / "library.json").write_text("{}")
    (data / "approval.json").write_text("unpublished")
    site = SNIPPET.read_text().replace("127.0.0.1:8787", "127.0.0.1:1")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    config = tmp_path / "Caddyfile"
    config.write_text("{\n admin off\n auto_https off\n persist_config off\n}\n"
                      f"http://:{port} {{\n bind 127.0.0.1\n{site}\n}}\n")
    process = subprocess.Popen(
        ["caddy", "run", "--config", str(config)], env={**os.environ, "HOME": str(tmp_path)},
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(100):
            if process.poll() is not None:
                pytest.fail("Caddy did not accept the site configuration")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=1):
                    break
            except OSError:
                time.sleep(0.05)
        for host in next(line for line in site.splitlines() if line.startswith("@flyvendebonder host ")).split()[2:]:
            client = http.client.HTTPConnection("127.0.0.1", port, timeout=3)

            def request(path, status, method="GET"):
                client.request(method, path, headers={"Host": host})
                res = client.getresponse()
                body = res.read()
                assert res.status == status, (host, path, res.status)
                assert res.getheader("Cache-Control") == "private, no-store"
                assert res.getheader("Set-Cookie") is None
                return body

            assert request("/app/", 200) == b"reader"
            assert request("/api/v1/published/library.json", 200) == b"{}"
            request("/api/v1/published/library.json?property_id=3", 403)
            for path in ("/api/v1/admin/session", "/api/v1/profile/current", "/api/v1/photos",
                         "/api/v1/published/approval.json", "/app/dev-overlays/private.webp", "/app/private.json", "/mcp"):
                request(path, 404)
            for method in ("POST", "PATCH", "PUT", "DELETE"):
                request("/api/v1/profile/current", 405, method)
                request("/api/v1/published/library.json", 405, method)
            client.close()
    finally:
        process.terminate()
        process.wait(timeout=5)

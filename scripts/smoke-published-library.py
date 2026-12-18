"""Check the anonymous origin contract without credentials or writes to the application."""

import argparse
import hashlib
import http.client
import json
import re
import ssl
from urllib.parse import urlsplit


def require(ok, name):
    if not ok:
        raise SystemExit("Sjekk feilet: " + name)


def verify(origin: str, sha: str):
    url = urlsplit(origin)
    require(url.path in ("", "/") and not url.query and not url.fragment and not url.username, "adresse")
    if url.scheme == "https":
        client = http.client.HTTPSConnection(url.hostname, url.port, timeout=25, context=ssl.create_default_context())
    else:
        require(url.scheme == "http" and url.hostname == "127.0.0.1", "lokal HTTP")
        client = http.client.HTTPConnection(url.hostname, url.port, timeout=25)

    def request(path, method="GET", statuses=(200,), limit=4 * 1024 * 1024):
        client.request(method, path, headers={"Accept-Encoding": "identity", "Cache-Control": "no-cache"})
        response = client.getresponse()
        require(response.status in statuses, f"{method} {path.split('?')[0].split('/')[1]} ({response.status})")
        require(response.getheader("Set-Cookie") is None, "uventet økt")
        if path.startswith("/api/v1/published/") or path == "/app/":
            require("no-store" in response.getheader("Cache-Control", ""), "cache")
        body = response.read(limit + 1)
        require(len(body) <= limit, "svarstørrelse")
        return body

    try:
        require(re.fullmatch("[0-9a-f]{40}", sha), "versjonsformat")
        require(json.loads(request("/deployment.json"))["sha"] == sha, "versjon")
        require(json.loads(request("/api/v1/health"))["status"] == "ok", "helse")
        html = request("/app/").decode()
        require("Kart og bilder" in html and "noindex" in html, "lesevisning")
        assets = re.findall(r'(?:href|src)="(/app/assets/[a-zA-Z0-9._-]+)"', html)
        require(len(assets) >= 2, "ressurser")
        for path in assets:
            require(len(request(path)) > 100, "klientfiler")
        request("/info/")
        for path in (
            "/api/v1/admin/session", "/api/v1/admin/login", "/api/v1/profile/current", "/api/v1/logs",
            "/api/v1/library/analysis", "/api/v1/library/catalog", "/api/v1/photos", "/api/v1/photos/page",
            "/api/v1/timeline/dates", "/api/v1/fields", "/api/v1/assets/photos/original/test.jpg",
            "/api/v1/assets/photos/web/test.jpg", "/api/v1/assets/photos/thumb/test.jpg",
            "/app/dev-overlays/catalog.json", "/api/v1/published/current", "/api/v1/published/approval.json",
            "/api/v1/published/library.json?property_id=2", "/api/v1/published/library.json?year=1900",
            "/api/v1/published/library.json?farm_id=2", "/api/v1/published/library.json?include_exif=true",
            "/api/v1/published/library.json?photo_id=unlisted", "/api/v1/published/other/library.json",
            "/api/v1/published/mcp", "/mcp", "/openapi.json",
        ):
            request(path, statuses=(403, 404), limit=2048)
        catalog = "/api/v1/published/library.json"
        report = json.loads(request(catalog))
        require(set(report) - {"history"} == {"year", "images", "captures", "overlays", "report"}, "katalog")
        for verb in ("POST", "PUT", "PATCH", "DELETE"):
            # This is a static GET-only document. Never address an actual mutation endpoint.
            request(catalog, method=verb, statuses=(405,), limit=2048)
        entries, readings = report["captures"], report["report"]["photos"]
        pair = report["report"]["pair"]
        dates = [p["day"] for p in readings] + [pair[k]["day"] for k in ("first", "second")]
        dates.extend(o["capturedDate"] for o in report["overlays"])
        require(all(day.startswith(str(report["year"]) + "-") for day in dates), "år")
        require(pair["first"]["day"] < pair["second"]["day"], "datopar")
        require(entries and len(entries) == len(readings) and report["overlays"], "antall")
        require(all(set(p) == {"lat", "lng", "src", "thumb"} for p in entries), "GPS-felter")
        history = report.get("history", [])
        require(all(set(p) == {"day", "clock", "width", "height", "src", "thumb", "lat", "lng"}
                    and int(p["day"][:4]) < report["year"] for p in history), "historikk")
        images = [p[k] for p in history[:1] for k in ("thumb", "src")] + [entries[0]["thumb"], entries[-1]["src"], *report["images"].values(),
                  report["overlays"][0]["imageUrl"]]
        for path in images:
            match = re.fullmatch(r"/api/v1/published/images/([a-f0-9]{64})\.webp", path)
            require(match, "bildeadresse")
            data = request(path, limit=16 * 1024 * 1024)
            require(data[8:12] == b"WEBP" and hashlib.sha256(data).hexdigest() == match[1], "bilde")
        print("OK: versjon, helse, app, datoer, bilder, avgrensning og skriveavvisning")
    finally:
        client.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("origin")
    parser.add_argument("sha")
    args = parser.parse_args()
    verify(args.origin, args.sha)

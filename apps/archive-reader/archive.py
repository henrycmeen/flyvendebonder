"""One read-only photo catalog. No imports, routes or cookies from the owner application."""

import hashlib
import io
import json
import os
import re
import secrets
import time
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from authlib.integrations.starlette_client import OAuth
from PIL import Image
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.middleware import Middleware
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.routing import Route

SESSION = "__Host-fb-archive"
FLOW = "__Host-fb-flow"
SESSION_SECONDS = 900
LOGIN_SECONDS = 180
HEADERS = {
    "Cache-Control": "private, no-store, max-age=0",
    "Pragma": "no-cache",
    "Vary": "Cookie",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
}


def require(value):
    if not value:
        raise ValueError("Ugyldig lesekonfigurasjon eller bildepakke")


def digest(data):
    return hashlib.sha256(data).hexdigest()


@dataclass(frozen=True)
class Policy:
    origin: str
    issuer: str
    authorize_url: str
    token_url: str
    jwks_uri: str
    client_id: str
    client_secret: str
    subjects: list[str]
    scope_digest: str
    catalog_digest: str


def load_catalog(root: Path, policy: Policy):
    require(root.resolve(strict=True) == root and not root.stat().st_mode & 0o077)
    file = root / "catalog.json"
    require(not file.is_symlink() and file.is_file() and file.stat().st_size < 8_388_608)
    content = file.read_bytes()
    require(digest(content) == policy.catalog_digest)
    document = json.loads(content)
    require(set(document) == {"photos", "scope"} and document["scope"] == policy.scope_digest)
    require(re.fullmatch("[0-9a-f]{64}", document["scope"]) and document["photos"])
    for photo in document["photos"]:
        require(set(photo) == {"day", "clock", "thumb", "view"})
        require(date.fromisoformat(photo["day"]).isoformat() == photo["day"])
        require(re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", photo["clock"]))
        for variant in ("thumb", "view"):
            require(re.fullmatch("[0-9a-f]{64}", photo[variant]))
    return document["photos"]


def read_webp(root: Path, key: str, limit: int):
    path = root / (key + ".webp")
    require(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size <= 8_388_608)
    payload = path.read_bytes()
    require(digest(payload) == key)
    with Image.open(io.BytesIO(payload), formats=("WEBP",)) as image:
        require(max(image.size) <= limit and image.n_frames == 1)
        require(not {"exif", "xmp", "icc_profile"}.intersection(image.info))
    return payload


@dataclass
class Grant:
    subject: str
    expires: float
    photos: dict[str, dict]


def application(policy: Policy, root: Path):
    """The same code serves the synthetic integration test and the HTTPS-only factory below."""
    require(isinstance(policy.subjects, list) and len(policy.subjects) == 2)
    require(all(isinstance(s, str) and s.strip() == s and 0 < len(s) <= 255 for s in policy.subjects))
    require(len(set(policy.subjects)) == 2)
    require(policy.client_id and policy.client_secret)
    catalog = load_catalog(root, policy)
    issuer = OAuth().register(
        name="reader", client_id=policy.client_id, client_secret=policy.client_secret,
        authorize_url=policy.authorize_url, access_token_url=policy.token_url,
        jwks_uri=policy.jwks_uri, issuer=policy.issuer,
        id_token_signing_alg_values_supported=["RS256"],
        client_kwargs={"scope": "openid", "code_challenge_method": "S256",
                       "token_endpoint_auth_method": "client_secret_basic", "timeout": 8,
                       "trust_env": False, "follow_redirects": False},
    )
    callback = policy.origin + "/archive/callback"
    pending = {}
    sessions: dict[str, Grant] = {}

    def current(request: Request):
        key = request.cookies.get(SESSION)
        grant = sessions.get(key)
        if grant and grant.expires > time.monotonic() and grant.subject in policy.subjects:
            return grant
        sessions.pop(key, None)
        return None

    async def boundary(request: Request, call_next):
        # Fixed host and handlers only. Never accept a farm, role, file or destination from a URL.
        if (request.headers.get("host") != urlsplit(policy.origin).netloc
                or (request.url.path != "/archive/callback" and request.url.query)
                or request.headers.get("origin", policy.origin) != policy.origin):
            response = Response(status_code=403)
        else:
            try:
                response = await call_next(request)
            except Exception:
                # Do not send IDs, tokens, paths, provider errors or exception details to a browser/log.
                response = Response(status_code=503)
        response.headers.update(HEADERS)
        return response

    async def login(request: Request):
        if request.headers.get("sec-fetch-site") != "same-origin":
            return Response(status_code=403)
        now = time.monotonic()
        for key, (expires, _) in list(pending.items()):
            if expires <= now:
                pending.pop(key)
        for key, grant in list(sessions.items()):
            if grant.expires <= now:
                sessions.pop(key)
        if len(pending) >= 64 or len(sessions) >= 32:
            return Response(status_code=429)
        flow = secrets.token_urlsafe(32)
        auth = await issuer.create_authorization_url(redirect_uri=callback, prompt="login")
        sessions.pop(request.cookies.get(SESSION), None)
        pending.pop(request.cookies.get(FLOW), None)
        pending[flow] = (now + LOGIN_SECONDS, auth)
        response = RedirectResponse(auth["url"], status_code=303)
        response.set_cookie(FLOW, flow, max_age=LOGIN_SECONDS, secure=True, httponly=True, samesite="lax")
        return response

    async def finish(request: Request):
        flow = request.cookies.get(FLOW)
        query = request.query_params
        denied = RedirectResponse(policy.origin + "/app/#archive-denied", 303)
        denied.delete_cookie(FLOW, secure=True, httponly=True, samesite="lax")
        entry = pending.get(flow)
        if not entry or entry[0] <= time.monotonic():
            return denied
        expires, auth = entry
        if (len(query.getlist("code")) != 1 or len(query.getlist("state")) != 1
                or "error" in query or not query["state"].isascii() or not secrets.compare_digest(auth["state"], query["state"])
                or query.get("iss", policy.issuer) != policy.issuer):
            pending.pop(flow, None)
            return denied
        try:
            token = await issuer.fetch_access_token(
                redirect_uri=callback, code=query["code"], code_verifier=auth["code_verifier"],
                grant_type="authorization_code",
            )
            claims = await issuer.parse_id_token(token, nonce=auth["nonce"], leeway=15)
            require(claims and claims["iss"] == policy.issuer and claims["sub"] in policy.subjects)
            require(claims["aud"] in (policy.client_id, [policy.client_id]))
            require(claims.get("azp", policy.client_id) == policy.client_id)
            require(claims["nonce"] == auth["nonce"] and claims["iat"] <= time.time() + 15)
            duration = min(SESSION_SECONDS, int(claims["exp"] - time.time()))
            require(duration > 0 and time.monotonic() < expires)
        except Exception:
            pending.pop(flow, None)
            return denied
        # Consume the transaction once, including in a race with another callback or logout.
        if pending.pop(flow, None) is not entry:
            return denied
        session = secrets.token_urlsafe(32)
        sessions[session] = Grant(
            claims["sub"], time.monotonic() + duration,
            {secrets.token_urlsafe(18): record for record in catalog},
        )
        response = RedirectResponse(policy.origin + "/app/#archive-ready", 303)
        response.delete_cookie(FLOW, secure=True, httponly=True, samesite="lax")
        response.set_cookie(SESSION, session, max_age=duration, secure=True, httponly=True, samesite="strict")
        return response

    async def status(request: Request):
        grant = current(request)
        remaining = max(0, int(grant.expires - time.monotonic())) if grant else 0
        return JSONResponse({"expires_in": remaining})

    async def photos(request: Request):
        grant = current(request)
        if not grant:
            return Response(status_code=401)
        if (request.headers.get("sec-fetch-site") != "same-origin"
                or request.headers.get("x-archive-action") != "photos"):
            return Response(status_code=403)
        return JSONResponse([
            {"id": key, "day": item["day"], "clock": item["clock"]}
            for key, item in grant.photos.items()
        ])

    async def image(request: Request):
        grant = current(request)
        if not grant:
            return Response(status_code=401)
        item = grant.photos.get(request.path_params["key"])
        variant = request.path_params["variant"]
        if (not item or variant not in ("thumb", "view")
                or request.headers.get("sec-fetch-site") != "same-origin"
                or request.headers.get("sec-fetch-dest") != "image"):
            return Response(status_code=404)
        try:
            data = await run_in_threadpool(read_webp, root, item[variant], 384 if variant == "thumb" else 1600)
        except (ValueError, OSError):
            return Response(status_code=404)
        if current(request) is not grant:
            return Response(status_code=401)
        return Response(data, media_type="image/webp")

    async def logout(request: Request):
        if request.headers.get("origin") != policy.origin or request.headers.get("x-archive-action") != "logout":
            return Response(status_code=403)
        sessions.pop(request.cookies.get(SESSION), None)
        pending.pop(request.cookies.get(FLOW), None)
        response = Response(status_code=204)
        for name in (FLOW, SESSION):
            response.delete_cookie(name, secure=True, httponly=True, samesite="lax" if name == FLOW else "strict")
        return response

    return Starlette(routes=[
        Route("/archive/login", login), Route("/archive/callback", finish),
        Route("/archive/session", status), Route("/archive/photos", photos),
        Route("/archive/images/{key}/{variant}", image),
        Route("/archive/logout", logout, methods=["POST"]),
    ], middleware=[Middleware(BaseHTTPMiddleware, dispatch=boundary)])


def create_app():
    """One worker, behind a same-origin HTTPS proxy. There is no sign-up or default user."""
    config = Path(os.environ["FB_ARCHIVE_POLICY"])
    require(config.is_absolute() and config.resolve(strict=True) == config)
    require(config.is_file() and not config.stat().st_mode & 0o077)
    policy = Policy(**json.loads(config.read_bytes()))
    base = urlsplit(policy.origin)
    require(base.scheme == "https" and base.hostname and base.username is None and policy.origin == "https://" + base.netloc)
    provider = urlsplit(policy.issuer)
    for url in (policy.issuer, policy.authorize_url, policy.token_url, policy.jwks_uri):
        endpoint = urlsplit(url)
        require(endpoint.scheme == "https" and endpoint.hostname and endpoint.netloc == provider.netloc)
        require(endpoint.username is None and not endpoint.query and not endpoint.fragment)
    return application(policy, Path(os.environ["FB_ARCHIVE_PACKAGE"]))

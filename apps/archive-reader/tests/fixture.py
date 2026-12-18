"""Local test provider. Generates ephemeral signing keys and synthetic files only."""

import base64
import hashlib
import io
import secrets
import sqlite3
import time
from urllib.parse import parse_qs, urlencode

from joserfc import jwt
from joserfc.jwk import RSAKey
from PIL import Image, ImageDraw
from starlette.applications import Starlette
from starlette.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.routing import Route

import prepare
from archive import Policy


def fixtures(root):
    source = root / "source"
    (source / "photos/web").mkdir(parents=True)
    db = root / "test.sqlite"
    with sqlite3.connect(db) as connection:
        connection.executescript("""
            CREATE TABLE properties(id, user_id, farm_id);
            INSERT INTO properties VALUES(10, 4, 1), (11, 4, 1), (12, 5, 2), (13, 4, 2);
            CREATE TABLE farm_memberships(farm_id, user_id, role, status);
            INSERT INTO farm_memberships VALUES(1,4,'owner','active'), (2,5,'owner','active'), (2,4,'owner','active');
            CREATE TABLE photos(id, user_id, property_id, captured_date, captured_at, source_hash, notes);
            CREATE TABLE photo_assets(photo_id, kind, path, checksum);
        """)
        # A second farm, another owner, an unassigned photo and a mismatched owner/property must stay out.
        for i, (owner, prop) in enumerate([(4, 10), (4, 11), (4, 10), (4, 11), (5, 12), (4, 13), (4, None), (5, 10)]):
            day = f"{2025 - i}-05-12"
            image = Image.new("RGB", (900, 510), ("#265462", "#406549", "#745436", "#485368")[i % 4])
            ImageDraw.Draw(image).text((38, 220), f"Syntetisk testbilde {i+1}", fill="white", font_size=44)
            buffer = io.BytesIO()
            exif = Image.Exif()
            exif[270] = "excluded-metadata"
            image.save(buffer, "JPEG", exif=exif)
            name = f"photos/web/sample-{i}.jpg"
            (source / name).write_bytes(buffer.getvalue())
            connection.execute("INSERT INTO photos VALUES (?,?,?,?,?,?,?)",
                               (i, owner, prop, day, day + " 11:20:45", str(i), "private-test-note"))
            connection.execute("INSERT INTO photo_assets VALUES (?, 'web', ?, ?)",
                               (i, name, prepare.sha(buffer.getvalue())))
            connection.execute("INSERT INTO photo_assets VALUES (?, 'original', 'no-original', ?)", (i, str(i)))
    connection.close()
    scope = dict(owner_id=4, farm_id=1, property_ids=[10, 11])
    scope["approved_digest"], _ = prepare.inspect(db, scope)
    package = root / "package"
    digest = prepare.export(db, scope, source, package)
    return scope, digest, package


class Provider:
    def __init__(self, origin, issuer):
        self.origin = origin
        self.issuer = issuer
        self.key = RSAKey.generate_key(auto_kid=True)
        self.secret = secrets.token_urlsafe(32)
        self.forms = {}
        self.codes = {}
        self.claim_override = {}
        self.wrong_signature = False
        self.app = Starlette(routes=[
            Route("/authorize", self.authorize),
            Route("/choose/{attempt}", self.choose, methods=["POST"]),
            Route("/token", self.token, methods=["POST"]),
            Route("/keys", self.keys),
        ])

    def policy(self, scope, catalog_digest):
        return Policy(
            origin=self.origin, issuer=self.issuer, authorize_url=self.issuer + "/authorize",
            token_url=self.issuer + "/token", jwks_uri=self.issuer + "/keys", client_id="demo",
            client_secret=self.secret, subjects=["account-a", "account-b"],
            scope_digest=scope["approved_digest"], catalog_digest=catalog_digest,
        )

    async def keys(self, request):
        return JSONResponse({"keys": [self.key.as_dict(private=False)]})

    async def authorize(self, request):
        args = request.query_params
        if (args.get("client_id") != "demo" or args.get("scope") != "openid"
                or args.get("redirect_uri") != self.origin + "/archive/callback"
                or args.get("response_type") != "code" or args.get("code_challenge_method") != "S256"
                or not all(args.get(k) for k in ("code_challenge", "state", "nonce"))):
            return Response(status_code=400)
        attempt = secrets.token_urlsafe(24)
        self.forms[attempt] = args
        return HTMLResponse(
            '<!doctype html><html lang="nb"><meta name="viewport" content="width=device-width, initial-scale=1">'
            '<title>Lokalt testarkiv</title><style>body{font:16px system-ui;margin:10vh auto;padding:1em;'
            'max-width:24em;color:#223c36}button{display:block;width:100%;padding:14px;border:0;border-radius:12px;'
            'background:#234c41;color:white;font:inherit;margin:12px auto;cursor:pointer}</style>'
            '<h1>Lokalt testarkiv</h1><p>Velg en fiktiv identitet for å prøve visningen med eksempelbilder.</p>'
            f'<form method="post" action="/choose/{attempt}">'
            '<button name="user" value="a">Testbruker 1</button><button name="user" value="b">Testbruker 2</button>'
            '<button name="user" value="c">Test uten tilgang</button></form></html>',
            headers={"Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
                     "Content-Security-Policy": f"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self' {self.origin}"},
        )

    async def choose(self, request):
        args = self.forms.pop(request.path_params["attempt"], None)
        choice = parse_qs((await request.body()).decode()).get("user", [""])[0]
        if not args or choice not in {"a", "b", "c"}:
            return Response(status_code=403)
        code = secrets.token_urlsafe(32)
        self.codes[code] = (args, "account-" + choice)
        query = urlencode({"state": args["state"], "code": code})
        return RedirectResponse(args["redirect_uri"] + "?" + query, status_code=303, headers={"Cache-Control": "no-store"})

    async def token(self, request):
        auth = base64.b64encode(("demo:" + self.secret).encode()).decode()
        form = {k: v[0] for k, v in parse_qs((await request.body()).decode()).items()}
        record = self.codes.pop(form.get("code"), None)
        if not record or request.headers.get("authorization") != "Basic " + auth:
            return Response(status_code=401)
        args, subject = record
        challenge = base64.urlsafe_b64encode(hashlib.sha256(form.get("code_verifier", "").encode()).digest()).decode().rstrip("=")
        if (args["code_challenge"] != challenge or form.get("grant_type") != "authorization_code"
                or form.get("redirect_uri") != args["redirect_uri"]):
            return Response(status_code=403)
        now = int(time.time())
        claims = dict(sub=subject, iss=self.issuer, iat=now, exp=now + 1800, aud="demo", nonce=args["nonce"])
        claims.update(self.claim_override)
        signing_key = RSAKey.generate_key() if self.wrong_signature else self.key
        signed = jwt.encode({"alg": "RS256", "kid": self.key.kid}, claims, signing_key)
        return JSONResponse({"id_token": signed, "access_token": secrets.token_urlsafe(24), "token_type": "Bearer"})

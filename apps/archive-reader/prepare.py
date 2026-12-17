"""Offline only. Scope, source snapshot, approval and output are never web roots."""

import argparse
import hashlib
import io
import json
import os
import sqlite3
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

from PIL import Image, ImageOps


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def require(value):
    if not value:
        raise ValueError("Avvik i gårdsavgrensning, kilde eller godkjenning")


def inspect(database: Path, scope: dict) -> tuple[str, list]:
    farm, owner, properties = scope["farm_id"], scope["owner_id"], scope["property_ids"]
    require(properties and all(type(i) is int and i > 0 for i in [farm, owner, *properties]))
    with closing(sqlite3.connect(database.resolve(strict=True).as_uri() + "?mode=ro", uri=True)) as db:
        db.execute("PRAGMA query_only=1")
        db.execute("BEGIN")
        allowed = db.execute("""
            SELECT p.id FROM properties p JOIN farm_memberships m
              ON p.farm_id = m.farm_id AND p.user_id = m.user_id
            WHERE p.farm_id = ? AND p.user_id = ? AND m.role = 'owner' AND m.status = 'active'
            ORDER BY p.id
        """, (farm, owner)).fetchall()
        require([row[0] for row in allowed] == sorted(properties))
        rows = db.execute("""
            SELECT p.property_id, p.id, p.captured_date, p.captured_at, p.source_hash, a.path, a.checksum
            FROM photos p JOIN properties k ON k.id = p.property_id AND p.user_id = k.user_id
            LEFT JOIN photo_assets a ON a.photo_id = p.id AND a.kind = 'web'
            WHERE k.farm_id = ? AND k.user_id = ?
            ORDER BY p.captured_date DESC, p.captured_at DESC, p.id
        """, (farm, owner)).fetchall()
    require(rows and all(row[0] in properties and row[5] and row[6] for row in rows))
    return sha(json.dumps([farm, owner, allowed, rows], separators=(",", ":")).encode()), rows


def render(image: Image.Image, size: int, output: Path) -> str:
    rgb = image.copy()
    rgb.thumbnail((size, size), Image.Resampling.LANCZOS)
    rgb.info.clear()
    data = io.BytesIO()
    rgb.save(data, "WEBP", quality=90)
    key = sha(data.getvalue())
    (output / (key + ".webp")).write_bytes(data.getvalue())
    return key


def export(database: Path, scope: dict, storage: Path, output: Path):
    revision, rows = inspect(database, scope)
    require(scope["approved_digest"] == revision)
    root = storage.resolve(strict=True)
    output.mkdir(mode=0o700, exist_ok=False)
    photos = []
    for _, _, day, captured, _, relative, checksum in rows:
        require(relative.startswith("photos/web/") and ".." not in Path(relative).parts)
        path = root / relative
        require(path.resolve(strict=True) == path and path.is_file() and path.stat().st_size <= 16_777_216)
        source = path.read_bytes()
        require(sha(source) == checksum and date.fromisoformat(day).isoformat() == day)
        with Image.open(io.BytesIO(source), formats=("JPEG", "WEBP")) as image:
            require(getattr(image, "n_frames", 1) == 1 and max(image.size) <= 4096)
            rgb = ImageOps.exif_transpose(image).convert("RGB")
            photos.append({
                "day": day, "clock": datetime.fromisoformat(captured).strftime("%H:%M"),
                "thumb": render(rgb, 384, output), "view": render(rgb, 1600, output),
            })
    content = json.dumps({"scope": revision, "photos": photos}, separators=(",", ":")).encode()
    (output / "catalog.json").write_bytes(content)
    return sha(content)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("database", type=Path)
    parser.add_argument("scope", type=Path)
    parser.add_argument("--storage", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    scope = json.loads(args.scope.read_bytes())
    if args.storage and args.output:
        print("Kontrollsum for privat katalog", export(args.database, scope, args.storage, args.output))
    elif not args.storage and not args.output:
        scope_sum, selected = inspect(args.database, scope)
        print("Valgte bilder", len(selected), "Kildeavtrykk", scope_sum)
    else:
        parser.error("Angi både --storage og --output ved eksport.")

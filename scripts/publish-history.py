"""Append an approved historical photo selection to an existing public reader package."""
import hashlib
import io
import json
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageOps


def digest(data):
    return hashlib.sha256(data).hexdigest()


def render(image, root, size):
    copy = image.copy()
    copy.thumbnail((size, size), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    copy.save(buf, "WEBP", quality=85, method=3)
    data = buf.getvalue()
    name = digest(data) + ".webp"
    with Image.open(io.BytesIO(data)) as check:
        check.load()
        if set(check.info).intersection({"exif", "icc_profile", "xmp"}):
            raise ValueError("Unexpected metadata")
    (root / "images" / name).write_bytes(data)
    return "/api/v1/published/images/" + name


def main(db, storage, current, output, approval=None):
    with sqlite3.connect(Path(db).resolve().as_uri() + "?mode=ro", uri=True) as con:
        rows = con.execute("""
            SELECT p.property_id,p.id,p.source_hash,p.captured_date,p.captured_at,
                   p.lat,p.lng,a.path
            FROM photos p JOIN photo_assets a ON a.photo_id=p.id
            WHERE a.kind='original' ORDER BY p.id
        """).fetchall()
    catalog = (Path(current) / "library.json").read_bytes()
    key = digest(catalog + json.dumps(rows).encode())
    if not approval:
        print(key, len(rows), len(set(r[0] for r in rows)))
        return
    doc = json.loads(catalog)
    if key != approval or len({r[0] for r in rows}) != 1 or "history" in doc:
        raise ValueError("Selection changed or outside approved scope")
    past = [r for r in rows if int(r[3][:4]) < doc["year"]]
    if len(past) + len(doc["captures"]) != len(rows):
        raise ValueError("Unexpected base year coverage")
    root = Path(output)
    if any(p.is_symlink() for p in Path(current).rglob("*")):
        raise ValueError("Unexpected link")
    shutil.copytree(current, root)
    source = Path(storage).resolve(strict=True)
    doc["history"] = []
    for _, _, sha, day, timestamp, lat, lng, path in past:
        original = (source / path).resolve(strict=True)
        original.relative_to(source)
        raw = original.read_bytes()
        when = datetime.fromisoformat(timestamp)
        if (digest(raw) != sha or when.date().isoformat() != day
                or not (-90 <= lat <= 90 and -180 <= lng <= 180)):
            raise ValueError("Invalid photo or location")
        with Image.open(io.BytesIO(raw)) as im:
            im.draft("RGB", (1600, 1000))
            image = ImageOps.exif_transpose(im).convert("RGB")
            image.info.clear()
            doc["history"].append(dict(day=day, clock=when.strftime("%H:%M"),
                lat=lat, lng=lng, width=image.width, height=image.height,
                src=render(image, root, 2048), thumb=render(image, root, 400)))
    (root / "library.json").write_text(json.dumps(doc, separators=(",", ":"), allow_nan=False))
    print("Exported", len(past))


if __name__ == "__main__":
    main(*sys.argv[1:])

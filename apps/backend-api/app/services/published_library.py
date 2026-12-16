"""Offline publication. Neither the approval nor the source directories are served."""

from __future__ import annotations

import hashlib
import io
import json
import re
from pathlib import Path
from typing import Optional

from PIL import Image, ImageOps
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Photo, PhotoAsset, Property
from .library_analysis import Digest, PhotoSource, Record, _read, library_folder, property_key, verified_manifest
from .library_catalog import Catalog, Overlay, _overlay_entry

BASE = "/api/v1/published/"


class Approval(Record):
    """Private, operator-reviewed scope, never inferred from a request or an active profile."""

    year: int = Field(ge=2000, le=2100)
    property_id: int = Field(gt=0)
    property_key: Digest
    revision: Digest
    catalog: Digest
    photo_locks: list[Digest] = Field(min_length=1, max_length=100)
    # Keys are ordinal layer/zoom/column/row.webp, not host paths.
    tiles: dict[str, Digest]


def require(condition: bool) -> None:
    if not condition:
        raise ValueError("Publiseringen samsvarer ikke med godkjenningen")


def photo_lock(source: str, web: str, lat: float, lng: float) -> str:
    values = [source, web, round(lat, 6), round(lng, 6)]
    return hashlib.sha256(json.dumps(values, allow_nan=False, separators=(",", ":")).encode()).hexdigest()


def _asset(root: Path, relative: str, digest: str, limit: int) -> bytes:
    path = root / relative
    require(not Path(relative).is_absolute() and ".." not in Path(relative).parts)
    require(path.resolve(strict=True) == path and root in path.parents)
    return _read(path, limit, digest)


def _render(data: bytes, output: Path, size: Optional[int] = None, *, tile: Optional[int] = None) -> str:
    # Rebuild from decoded pixels. No metadata, original containers, profiles or filenames.
    with Image.open(io.BytesIO(data), formats=("JPEG", "WEBP")) as source:
        require(getattr(source, "n_frames", 1) == 1 and max(source.size) <= 8192)
        if tile:
            require(source.size == (tile, tile))
        image = ImageOps.exif_transpose(source).convert("RGBA" if "A" in source.getbands() else "RGB")
        image.info.clear()
        if size:
            image.thumbnail((size, size), Image.Resampling.LANCZOS)
        buffer = io.BytesIO()
        image.save(buffer, "WEBP", quality=92, method=4)
    pixels = buffer.getvalue()
    if tile:
        dest = output
    else:
        dest = output / "images" / (hashlib.sha256(pixels).hexdigest() + ".webp")
    dest.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    dest.write_bytes(pixels)
    return BASE + "images/" + dest.name


def _photo(db: Session, prop: Property, item: PhotoSource, lock: str, storage: Path, output: Path) -> dict:
    row = db.execute(
        select(Photo.lat, Photo.lng, PhotoAsset.path, PhotoAsset.checksum)
        .join(PhotoAsset, PhotoAsset.photo_id == Photo.id)
        .where(
            Photo.id == item.photo_id, Photo.user_id == prop.user_id, Photo.property_id == prop.id,
            Photo.captured_date == item.day, Photo.source_hash == item.source_sha256, PhotoAsset.kind == "web",
        )
    ).one()
    require(-90 <= row.lat <= 90 and -180 <= row.lng <= 180)
    require(row.checksum is not None and photo_lock(item.source_sha256, row.checksum, row.lat, row.lng) == lock)
    require(row.path.startswith("photos/web/"))
    data = _asset(storage, row.path, row.checksum, 16 * 1024 * 1024)
    return {
        "lat": round(row.lat, 6), "lng": round(row.lng, 6),
        "src": _render(data, output, 1600), "thumb": _render(data, output, 384),
    }


def _tile_layer(layer: Overlay, index: int, pins: dict[str, str], media: Path, output: Path) -> dict:
    tiles = layer.tileLayer
    require(tiles is not None and 0 <= tiles.minZoom <= tiles.maxNativeZoom <= tiles.maxZoom <= 24)
    require(tiles.tileSize in (256, 512) and tiles.tileCount > 0)
    source = tiles.urlTemplate.split("/")[3]
    matches = [name for name in pins if name.startswith(f"{index}/")]
    require(len(matches) == tiles.tileCount)
    for name in matches:
        require(re.fullmatch(r"[0-9]{1,3}/[0-9]{1,2}/[0-9]{1,9}/[0-9]{1,9}\.webp", name) is not None)
        _, z, x, y = map(int, name[:-5].split("/"))
        require(tiles.minZoom <= z <= tiles.maxNativeZoom and x < 2**z and y < 2**z)
        data = _asset(media, source + "/" + name.split("/", 1)[1], pins.pop(name), 2 * 1024 * 1024)
        _render(data, output / "tiles" / name, tile=tiles.tileSize)
    return {**tiles.model_dump(exclude={"urlTemplate"}), "urlTemplate": BASE + f"tiles/{index}/{{z}}/{{x}}/{{y}}.webp"}


def _overlay(layer: Overlay, index: int, pins: dict[str, str], media: Path, output: Path) -> dict:
    reading = _overlay_entry(layer, media).get("reading")
    require(reading is not None and layer.reading is not None)
    require(layer.bounds.south < layer.bounds.north and layer.bounds.west < layer.bounds.east)
    data = _asset(media, Path(layer.imageUrl).name, layer.reading.source_sha256, 12 * 1024 * 1024)
    with Image.open(io.BytesIO(data), formats=("WEBP",)) as image:
        require(image.size == (layer.reading.width, layer.reading.height))
    # Keep field numbers, discard arbitrary titles, parcel identifiers, IDs and source paths.
    field = re.fullmatch(r"(Jorde|Skog) ([0-9]{1,3}) ortofoto", layer.label)
    entry = {
        "id": f"layer-{index}", "label": " ".join(field.groups()) if field else f"Ortofoto {index + 1}",
        "capturedDate": layer.capturedDate.isoformat(), "bounds": layer.bounds.model_dump(),
        "imageUrl": _render(data, output), "reading": reading,
    }
    if layer.tileLayer:
        entry["tileLayer"] = _tile_layer(layer, index, pins, media, output)
    return entry


def export_library(
    db: Session, approval: Approval, reports: Path, storage: Path, media: Path, output: Path,
) -> dict:
    """Build a new, unserved directory. Never replace or activate a live release."""
    prop = db.get(Property, approval.property_id)
    require(prop is not None and property_key(prop) == approval.property_key)
    folder = library_folder(db, reports, prop, prop.user_id)
    require(folder is not None)
    manifest = verified_manifest(db, folder, prop, approval.revision)
    require(manifest is not None and len(manifest.photo_sources) == len(approval.photo_locks))
    require(all(s.day.year == approval.year for s in [*manifest.ortho_sources, *manifest.photo_sources]))
    catalog = Catalog.model_validate_json(_read(folder / "catalog.json", 512 * 1024, approval.catalog))
    reference = f"{prop.komm}-{prop.gnr}/{prop.bnr}/{prop.fnr}"
    require(catalog.property_key == approval.property_key and bool(catalog.overlays))
    require(all(o.propertyReference == reference and o.capturedDate.year == approval.year for o in catalog.overlays))
    storage, media = storage.resolve(strict=True), media.resolve(strict=True)
    output.mkdir(mode=0o700, parents=False, exist_ok=False)
    captures = [
        _photo(db, prop, source, lock, storage, output)
        for source, lock in zip(manifest.photo_sources, approval.photo_locks)
    ]
    pins = approval.tiles.copy()
    overlays = [_overlay(o, i, pins, media, output) for i, o in enumerate(catalog.overlays)]
    require(not pins)
    images = {}
    viewport = None
    for slot in ("first", "second", "terrain", "land", "drainage"):
        digest = manifest.preview_hashes[slot]
        data = _read(folder / f"{digest}.webp", 3 * 1024 * 1024, digest)
        with Image.open(io.BytesIO(data), formats=("WEBP",)) as source:
            viewport = viewport or source.size
            require(source.size == viewport and max(source.size) <= 4096 and source.getexif().get(274, 1) == 1)
        images[slot] = _render(data, output)
    require(images["first"] != images["second"])
    document = {
        "year": approval.year, "captures": captures, "overlays": overlays,
        "images": images, "report": manifest.report.model_dump(mode="json"),
    }
    (output / "library.json").write_text(json.dumps(document, allow_nan=False, separators=(",", ":")), encoding="utf-8")
    return {"photos": len(captures), "overlays": len(overlays), "tiles": len(approval.tiles)}

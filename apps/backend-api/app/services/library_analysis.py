"""Read an approved, property-specific analysis without writing to the photo catalogue."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import struct
from collections import Counter
from datetime import date
from pathlib import Path
from typing import Annotated, Literal, Optional

from PIL import Image
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FarmMembership, Photo, PhotoAsset, Property

Digest = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Count = Annotated[int, Field(ge=0)]
Slope = Annotated[float, Field(ge=0, le=90)]
Percent = Annotated[float, Field(ge=0, le=100)]
Channel = Annotated[float, Field(ge=0, le=255)]
Land = Annotated[int, Field(ge=0, le=10)]
Drainage = Annotated[int, Field(ge=0, le=4)]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Ground(Record):
    height_m: float
    slope_deg: Slope
    land: Land
    drainage: Drainage
    survey_year: Optional[int]


class Estimate(Record):
    distance_m: Count
    sensitivity_m: Count
    ground: Ground
    land_consistent: bool
    soil_consistent: bool
    in_ortho: Optional[bool]
    overlap_consistent: bool


class Capture(Record):
    day: date
    width: int = Field(gt=0)
    height: int = Field(gt=0)


class PhotoReading(Capture):
    clock: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    brightness: Channel
    green_percent: Percent
    angle_deg: Slope
    under: Ground
    target: Optional[Estimate]


class Ortho(Capture):
    resolution_cm: float = Field(gt=0)
    pixel_area_m2: float = Field(gt=0)
    input_count: Optional[Count]
    reconstructed: Optional[Count]
    edition: Optional[Count]
    kind: Literal["regenerated", "mosaic"]
    median_rgb: tuple[Channel, Channel, Channel]


class Metrics(Record):
    shared_pixels: int = Field(gt=0)
    common_daa: float = Field(gt=0)
    coverage_percent: Percent
    full_cells: Count
    neighbor_cells: int = Field(gt=0)
    dark: Count
    green: Count
    simultaneous: Count
    relaxed: Count
    stable: Count
    grid_m: int = Field(gt=0)
    shift_m: int = Field(gt=0)
    brightness_limit: float = Field(gt=0)
    green_limit_pp: float = Field(gt=0)


class Category(Record):
    code: Land
    cells: int = Field(gt=0)


class Context(Record):
    cells: int = Field(gt=0)
    land: list[Category]
    drainage: list[Category]
    survey_years: list[int]
    low_m: float
    median_m: float
    high_m: float
    slope_deg: Slope
    reference_m: float
    dark_m: Optional[float]
    green_m: Optional[float]


class SampleGrid(Record):
    """Metre cells located relative to the rendered crop. No geographic coordinates."""

    width: int = Field(gt=0)
    height: int = Field(gt=0)
    span_x: float = Field(gt=0)
    span_y: float = Field(gt=0)
    offset_x: float = Field(ge=0)
    offset_y: float = Field(ge=0)
    data: str


class Pair(Record):
    samples: SampleGrid
    first: Ortho
    second: Ortho
    metrics: Metrics
    context: Context


class Weather(Record):
    day: date
    rain_1: Optional[float]
    rain_3: Optional[float]
    rain_7: Optional[float]
    comparison_3: Optional[float]
    air_c: Optional[float]
    soil_c: Optional[float]


class Stations(Record):
    rain: str = Field(pattern=r"^SN[0-9]{1,8}$")
    regional: str = Field(pattern=r"^SN[0-9]{1,8}$")
    soil: int = Field(gt=0)


class Interval(Record):
    observed_days: int = Field(gt=0)
    nearby_days: Count
    rain_mm: float = Field(ge=0)
    mean_c: float


class Report(Record):
    stations: Stations
    interval: Optional[Interval]
    prepared_on: date
    terrain_release: date
    soil_release: date
    pair: Pair
    photos: list[PhotoReading] = Field(max_length=100)
    weather: list[Weather]


class Source(Record):
    day: date
    source_sha256: Digest
    preview_sha256: Digest


class PhotoSource(Source):
    photo_id: str = Field(min_length=1, max_length=128)


class Manifest(Record):
    schema_version: Literal[1]
    property_key: Digest
    ortho_sources: tuple[Source, Source]
    photo_sources: list[PhotoSource]
    preview_hashes: dict[str, Digest]
    report: Report


def property_key(prop: Property) -> str:
    scope = [prop.user_id, prop.farm_id, prop.id, prop.komm, prop.gnr, prop.bnr, prop.fnr]
    return hashlib.sha256(json.dumps(scope, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def _check(condition: bool) -> None:
    if not condition:
        raise ValueError("Ugyldig analysekobling")


def _verify_manifest(manifest: Manifest, key: str) -> None:
    report = manifest.report
    pair = report.pair
    days = {pair.first.day, pair.second.day}
    _check(manifest.property_key == key and pair.first.day < pair.second.day <= report.prepared_on)
    if report.interval:
        _check(report.interval.observed_days == (pair.second.day - pair.first.day).days + 1)
        _check(report.interval.nearby_days <= report.interval.observed_days)
    for item in (pair.first, pair.second):
        if item.reconstructed is not None:
            _check(item.input_count is not None and item.reconstructed <= item.input_count)
    _check(len(report.photos) == len(manifest.photo_sources))
    slots = {"first", "second", "terrain", "land", "drainage"}
    sources = [*manifest.ortho_sources, *manifest.photo_sources]
    _check(len({source.source_sha256 for source in sources}) == len(sources))
    _check(manifest.ortho_sources[0].preview_sha256 != manifest.ortho_sources[1].preview_sha256)
    for i, (capture, source) in enumerate(zip([pair.first, pair.second, *report.photos], sources)):
        slot = ("first", "second")[i] if i < 2 else f"photo{i - 2}"
        slots.add(slot)
        _check(source.day == capture.day <= report.prepared_on)
        _check(source.preview_sha256 == manifest.preview_hashes.get(slot))
    _check(slots == set(manifest.preview_hashes))
    for photo in report.photos:
        if photo.target:
            _check(photo.angle_deg >= 30 and photo.target.distance_m <= 200)
            _check((photo.target.in_ortho is not None) == (photo.day in days))
    days.update(photo.day for photo in report.photos)
    _check(len(report.weather) == len(days) and {item.day for item in report.weather} == days)

    m, context = pair.metrics, pair.context
    _check(abs(m.shared_pixels * pair.first.pixel_area_m2 / 1000 - m.common_daa) <= 0.005)
    _check(m.simultaneous <= min(m.dark, m.green) <= max(m.dark, m.green) <= m.neighbor_cells <= m.full_cells)
    _check(max(m.simultaneous, m.stable) <= m.relaxed <= m.neighbor_cells)
    _check(context.low_m <= context.median_m <= context.high_m)
    _check(m.full_cells * m.grid_m**2 <= context.cells <= m.common_daa * 1000 + 5)
    grid = pair.samples
    _check(grid.offset_x + grid.width <= grid.span_x and grid.offset_y + grid.height <= grid.span_y)
    data = base64.b64decode(grid.data, validate=True)
    _check(len(data) == grid.width * grid.height * 4)
    land_counts: Counter[int] = Counter()
    soil_counts: Counter[int] = Counter()
    # Big-endian decimetres, half degrees, then two four-bit map classes.
    for height, slope, codes in struct.iter_unpack(">hBB", data):
        if height == -32768:
            _check(slope == codes == 0)
            continue
        _check(slope <= 180)
        land_counts[codes >> 4] += 1
        soil_counts[codes & 15] += 1
    for categories, max_code, counts in ((context.land, 10, land_counts), (context.drainage, 4, soil_counts)):
        _check(len({row.code for row in categories if row.code <= max_code}) == len(categories))
        _check(sum(row.cells for row in categories) == context.cells)
        _check({row.code: row.cells for row in categories} == counts)


def _verify_photos(db: Session, prop: Property, manifest: Manifest) -> None:
    originals = manifest.photo_sources
    expected = {s.photo_id: (s.day, s.source_sha256) for s in originals}
    _check(len(originals) == len(expected))
    rows = db.execute(
        select(Photo.id, Photo.captured_date, Photo.source_hash, PhotoAsset.checksum, Photo.captured_at)
        .join(PhotoAsset, PhotoAsset.photo_id == Photo.id)
        .where(
            Photo.id.in_(expected.keys()),
            Photo.property_id == prop.id,
            Photo.user_id == prop.user_id,
            PhotoAsset.kind == "original",
        )
    ).all()
    _check(len(rows) == len(expected) and {row.id for row in rows} == set(expected))
    times = {s.photo_id: p.clock for s, p in zip(originals, manifest.report.photos)}
    for photo_id, day, source_hash, checksum, captured_at in rows:
        _check(expected[photo_id] == (day, source_hash) and checksum == source_hash)
        _check(captured_at.strftime("%H:%M") == times[photo_id])


def _read(path: Path, limit: int, checksum: Optional[str] = None) -> bytes:
    _check(not path.is_symlink() and path.is_file())
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    _check(0 < len(data) <= limit)
    if checksum is not None:
        _check(hashlib.sha256(data).hexdigest() == checksum)
    return data


def _images(folder: Path, hashes: dict[str, str]) -> dict[str, str]:
    images = {}
    remaining = 16 * 1024 * 1024
    viewport = None
    for slot, checksum in hashes.items():
        data = _read(folder / f"{checksum}.webp", min(remaining, 3 * 1024 * 1024), checksum)
        remaining -= len(data)
        with Image.open(io.BytesIO(data), formats=("WEBP",)) as image:
            _check(max(image.size) <= 4096 and image.n_frames == 1)
            _check(not {"exif", "xmp", "icc_profile"}.intersection(image.info))
            if not slot.startswith("photo"):
                viewport = viewport or image.size
                _check(image.size == viewport)
        images[slot] = "data:image/webp;base64," + base64.b64encode(data).decode("ascii")
    return images


def library_folder(db: Session, root: Path, prop: Property, owner_id: int) -> Optional[Path]:
    if prop.user_id != owner_id or db.scalar(
        select(FarmMembership.id).where(
            FarmMembership.user_id == owner_id,
            FarmMembership.farm_id == prop.farm_id,
            FarmMembership.role == "owner",
            FarmMembership.status == "active",
        )
    ) is None:
        return None
    key = property_key(prop)
    folder = root / "library-analysis" / key
    _check(not folder.parent.is_symlink() and not folder.is_symlink())
    return folder


def verified_manifest(
    db: Session, folder: Path, prop: Property, expected_revision: Optional[str] = None,
) -> Optional[Manifest]:
    current = folder / "current"
    if not current.exists():
        return None
    revision = _read(current, 65).decode("ascii").strip()
    _check(expected_revision is None or revision == expected_revision)
    _check(re.fullmatch(r"[0-9a-f]{64}", revision) is not None)
    manifest = Manifest.model_validate_json(_read(folder / f"{revision}.json", 4 * 1024 * 1024, revision))
    _verify_manifest(manifest, property_key(prop))
    _verify_photos(db, prop, manifest)
    return manifest


def library_analysis(db: Session, root: Path, prop: Property, owner_id: int) -> Optional[dict]:
    """Read one immutable revision. A missing or stale approval never falls back to another property."""
    folder = library_folder(db, root, prop, owner_id)
    manifest = verified_manifest(db, folder, prop) if folder is not None else None
    if manifest is None:
        return None
    # Keep source IDs, checksums, file paths and coordinates entirely server-side.
    return {
        "property_id": prop.id,
        "report": manifest.report.model_dump(mode="json"),
        "images": _images(folder, manifest.preview_hashes),
    }

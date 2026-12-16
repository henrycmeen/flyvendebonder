"""Owner-scoped references to existing media, separate from the public web build."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Literal, Optional

from pydantic import Field
from sqlalchemy.orm import Session

from ..models import Property
from .library_analysis import (
    Category, Channel, Digest, Percent, Record, Slope, Stations, Weather,
    _read, library_folder, property_key,
)


class PreviewReading(Record):
    source_sha256: Digest = Field(exclude=True)
    day: date
    prepared_on: date
    width: int = Field(gt=0)
    height: int = Field(gt=0)
    resolution_cm: float = Field(gt=0)
    alpha_percent: Percent
    brightness: Channel
    green_percent: Percent
    points: int = Field(gt=0)
    low_m: float
    median_m: float
    high_m: float
    slope_deg: Slope
    land: list[Category]
    drainage: list[Category]
    survey_years: list[int]
    stations: Stations
    weather: Weather


class Bounds(Record):
    north: float = Field(ge=-90, le=90)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-180, le=180)
    west: float = Field(ge=-180, le=180)


class Tiles(Record):
    urlTemplate: str = Field(pattern=r"^/app/dev-overlays/[A-Za-z0-9_-]+/\{z\}/\{x\}/\{y\}\.webp$")
    minZoom: int
    maxZoom: int
    maxNativeZoom: int
    tileSize: int = Field(gt=0)
    sourceKind: Literal["canonical", "preview", "unknown"]
    sourceWidthPx: int
    sourceHeightPx: int
    canonicalWidthPx: int
    canonicalHeightPx: int
    tileCount: int
    qualityScale: Optional[float] = None


class Overlay(Record):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    label: str = Field(max_length=160)
    propertyReference: str
    imageUrl: str = Field(pattern=r"^/app/dev-overlays/[A-Za-z0-9_-]+\.webp$")
    capturedDate: date
    bounds: Bounds
    opacity: float = Field(ge=0, le=1)
    tileLayer: Optional[Tiles] = None
    reading: Optional[PreviewReading] = None


class Catalog(Record):
    property_key: Digest
    overlays: list[Overlay] = Field(max_length=500)
    model_url: Optional[str] = Field(default=None, pattern=r"^/app/[A-Za-z0-9_-]+\.glb$")


def _overlay_entry(image: Overlay, media_root: Path) -> dict:
    entry = image.model_dump(mode="json", exclude={"reading"}, exclude_none=True)
    reading = image.reading
    if not reading or not (image.capturedDate == reading.day == reading.weather.day <= reading.prepared_on):
        return entry
    for categories, maximum in ((reading.land, 10), (reading.drainage, 4)):
        codes = {row.code for row in categories if row.code <= maximum}
        if len(codes) != len(categories) or sum(row.cells for row in categories) != reading.points:
            return entry
    # Keep the map available when an older preview was replaced, but hide stale observations.
    try:
        _read(media_root / Path(image.imageUrl).name, 12 * 1024 * 1024, reading.source_sha256)
    except (ValueError, OSError):
        return entry
    entry["reading"] = reading.model_dump(mode="json")
    return entry


def library_catalog(db: Session, root: Path, properties: list[Property], owner_id: int, media_root: Path) -> dict:
    entries = []
    model = None
    for index, prop in enumerate(properties):
        folder = library_folder(db, root, prop, owner_id)
        if folder is None or not (folder / "catalog.json").exists():
            continue
        catalog = Catalog.model_validate_json(_read(folder / "catalog.json", 512 * 1024))
        reference = f"{prop.komm}-{prop.gnr}/{prop.bnr}/{prop.fnr}"
        if catalog.property_key != property_key(prop) or any(
            image.propertyReference != reference for image in catalog.overlays
        ):
            raise ValueError("Feil eiendom")
        entries.extend(_overlay_entry(image, media_root) for image in catalog.overlays)
        if index == 0:
            model = catalog.model_url
    return {
        "property_id": properties[0].id if properties else None,
        "overlays": entries,
        "model_url": model,
    }

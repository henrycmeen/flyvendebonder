import base64
import hashlib
import io
import json

import pytest
from PIL import Image
from sqlalchemy import select

URL = "/api/v1/library/analysis"


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def publish(folder, manifest):
    encoded = json.dumps(manifest).encode()
    revision = checksum(encoded)
    (folder / f"{revision}.json").write_bytes(encoded)
    (folder / "current").write_text(revision + "\n")


def make_report(folder, key, photo):
    """Tiny, synthetic rasters. No paths or image data from a real property."""
    folder.mkdir(parents=True, exist_ok=True)
    images = {}
    for n, name in enumerate(("first", "second", "terrain", "land", "drainage", "photo0")):
        buffer = io.BytesIO()
        Image.new("RGB", (48, 25), (80, 30 + n * 40, 70)).save(buffer, "WEBP", lossless=True)
        images[name] = checksum(buffer.getvalue())
        (folder / f"{images[name]}.webp").write_bytes(buffer.getvalue())

    first, second = "2025-04-12", photo.captured_date.isoformat()
    ortho = dict(width=1200, height=700, resolution_cm=10, pixel_area_m2=0.01, median_rgb=[92, 111, 80],
                 input_count=None, reconstructed=None, edition=None)
    ground = dict(height_m=72, slope_deg=2.3, land=1, drainage=3, survey_year=2001)
    metrics = dict(
        common_daa=3.5, shared_pixels=350000, coverage_percent=70, full_cells=28, neighbor_cells=9,
        dark=1, green=2, simultaneous=0, relaxed=1, stable=0, grid_m=10, shift_m=1,
        brightness_limit=8, green_limit_pp=1.5,
    )
    context = dict(
        cells=3200, land=[dict(code=1, cells=3200)], drainage=[dict(code=3, cells=3200)],
        survey_years=[2001], low_m=68, median_m=73, high_m=76, slope_deg=3,
        reference_m=72, dark_m=69, green_m=74,
    )
    samples = dict(width=80, height=40, span_x=120, span_y=70, offset_x=20, offset_y=15,
                   data=base64.b64encode(bytes([2, 208, 6, 19]) * 3200).decode())
    report = dict(
        stations=dict(rain="SN123", regional="SN456", soil=99),
        interval=dict(observed_days=98, nearby_days=96, rain_mm=175.7, mean_c=11.6),
        prepared_on="2025-09-01", terrain_release="2023-03-01", soil_release="2025-04-01",
        pair=dict(samples=samples, first=dict(day=first, kind="regenerated", **ortho),
                  second=dict(day=second, kind="mosaic", **ortho), metrics=metrics, context=context),
        photos=[dict(
            day=second, clock=photo.captured_at.strftime("%H:%M"), width=400, height=300,
            brightness=101, green_percent=33, angle_deg=55, under=ground,
            target=dict(distance_m=40, sensitivity_m=12, ground=ground, land_consistent=False,
                        soil_consistent=True, in_ortho=True, overlap_consistent=False),
        )],
        weather=[dict(day=day, rain_1=0, rain_3=4, rain_7=None, comparison_3=3, air_c=8, soil_c=6)
                 for day in (first, second)],
    )
    manifest = dict(
        schema_version=1, property_key=key, preview_hashes=images, report=report,
        ortho_sources=[dict(day=first, source_sha256="a" * 64, preview_sha256=images["first"]),
                       dict(day=second, source_sha256="b" * 64, preview_sha256=images["second"])],
        photo_sources=[dict(photo_id=photo.id, day=second, source_sha256=photo.source_hash,
                            preview_sha256=images["photo0"])],
    )
    publish(folder, manifest)
    return manifest


@pytest.fixture
def prepared(client):
    from app.config import get_settings
    from app.database import SessionLocal
    from app.models import Photo, PhotoAnalysis, PhotoAsset, Property
    from app.services.library_analysis import property_key

    with SessionLocal() as db:
        photo = db.scalar(select(Photo).where(Photo.id.like("smoke-%")).order_by(Photo.id))
        key = property_key(db.get(Property, photo.property_id))
        folder = get_settings().app_data_root / "library-analysis" / key
        photo.source_hash = checksum(b"example camera original")
        db.add(PhotoAsset(photo_id=photo.id, kind="original", path="photos/original/test.jpg",
                          mime="image/jpeg", bytes=100, checksum=photo.source_hash))
        db.add(PhotoAnalysis(photo_id=photo.id, approved=True, ar5_class="Manuelt funn"))
        db.commit()
        return folder, make_report(folder, key, photo)


def test_verified_report_has_exact_values_and_keeps_manual_findings(client, prepared):
    from app.database import SessionLocal
    from app.models import PhotoAnalysis

    folder, manifest = prepared
    response = client.get(URL)
    assert response.status_code == 200
    assert "no-store" in response.headers["cache-control"] and "Cookie" in response.headers["vary"]
    result = response.json()
    assert result["report"] == manifest["report"]
    assert len(result["images"]) == 6
    assert all(image.startswith("data:image/webp;base64,") for image in result["images"].values())
    assert folder.name not in response.text and "source_sha256" not in response.text
    assert client.get(f"/api/v1/assets/library-analysis/{folder.name}/current").status_code == 404
    with SessionLocal() as db:
        finding = db.scalar(select(PhotoAnalysis).where(PhotoAnalysis.photo_id == manifest["photo_sources"][0]["photo_id"]))
        assert finding.approved and finding.ar5_class == "Manuelt funn"


def test_analysis_requires_signed_session_even_in_open_mode(client, prepared, monkeypatch):
    from app.config import get_settings

    assert client.get(URL, params={"property_id": 10}).status_code == 403
    client.post("/api/v1/admin/logout")
    denied = client.get(URL)
    assert denied.status_code == 401 and "no-store" in denied.headers["cache-control"]
    monkeypatch.setattr(get_settings(), "admin_access_open", True)
    assert client.get(URL).status_code == 403
    assert client.get("/api/v1/library/catalog").status_code == 403


def test_catalog_is_bound_to_active_owner_and_local_media(client, prepared, monkeypatch):
    from app.config import get_settings
    from app.database import SessionLocal
    from app.models import Photo, Property

    folder, manifest = prepared
    monkeypatch.setattr(get_settings(), "orthophoto_overlay_root", folder)
    with SessionLocal() as db:
        photo = db.get(Photo, manifest["photo_sources"][0]["photo_id"])
        prop = db.get(Property, photo.property_id)
        reference = f"{prop.komm}-{prop.gnr}/{prop.bnr}/{prop.fnr}"
    overlay = dict(
        id="demo", propertyReference=reference, label="Eksempel",
        imageUrl="/app/dev-overlays/example.webp", capturedDate="2025-01-30",
        bounds=dict(north=12, south=11, east=3, west=2), opacity=0.8,
    )
    path = folder / "catalog.json"
    url = "/api/v1/library/catalog"
    assert client.get(url).json()["overlays"] == []
    for changes in ({}, {"propertyReference": "other"}, {"imageUrl": "https://example.test/example.webp"}):
        path.write_text(json.dumps(dict(
            property_key=manifest["property_key"], overlays=[dict(overlay, **changes)], model_url="/app/example.glb",
        )))
        result = client.get(url)
        if changes:
            assert result.status_code == 409 and reference not in result.text
        else:
            assert result.json()["overlays"] == [overlay] and "no-store" in result.headers["cache-control"]

    data = (folder / (manifest["preview_hashes"]["second"] + ".webp")).read_bytes()
    preview = folder / "example.webp"
    preview.write_bytes(data)
    report = manifest["report"]
    reading = dict(
        day=report["pair"]["second"]["day"], source_sha256=checksum(data), width=48, height=25,
        prepared_on=report["prepared_on"], resolution_cm=12, alpha_percent=97, brightness=80, green_percent=32,
        points=8, land=[dict(code=1, cells=8)], drainage=[dict(code=0, cells=8)], survey_years=[],
        low_m=19, median_m=22, high_m=25, slope_deg=3, weather=report["weather"][1], stations=report["stations"],
    )
    overlay.update(capturedDate=reading["day"], reading=reading)
    path.write_text(json.dumps(dict(property_key=manifest["property_key"], overlays=[overlay])))
    result = client.get(url)
    assert result.json()["overlays"][0]["reading"]["points"] == 8
    assert checksum(data) not in result.text
    preview.write_bytes(b"replaced")
    assert "reading" not in client.get(url).json()["overlays"][0]


def test_offline_publication_is_pinned_to_pixels_position_owner_year_and_revision(prepared, tmp_path):
    from app.database import SessionLocal
    from app.models import FarmMembership, Photo, PhotoAsset, Property
    from app.services.published_library import Approval, export_library, photo_lock

    folder, manifest = prepared
    root = folder.parent.parent
    original = manifest["photo_sources"][0]
    report = manifest["report"]
    day = original["day"]
    preview = folder / (manifest["preview_hashes"]["second"] + ".webp")
    with SessionLocal() as db:
        photo = db.get(Photo, original["photo_id"])
        prop = db.get(Property, photo.property_id)
        reference = f"{prop.komm}-{prop.gnr}/{prop.bnr}/{prop.fnr}"
        web = db.scalar(select(PhotoAsset).filter_by(photo_id=photo.id, kind="web"))
        path = root / web.path
        exif = Image.Exif()
        exif[315] = "Hidden photographer"
        Image.new("RGB", (600, 400), (120, 125, 130)).save(path, exif=exif)
        web.checksum = checksum(path.read_bytes())
        db.flush()
        item = dict(
            id="internal-id", label="Hidden operator", propertyReference=reference,
            imageUrl=f"/app/dev-overlays/{preview.name}", capturedDate=day,
            bounds=dict(north=12, south=11, east=3, west=2), opacity=1,
            reading=dict(
                day=day, prepared_on=report["prepared_on"], source_sha256=checksum(preview.read_bytes()),
                width=48, height=25, resolution_cm=10, alpha_percent=90, brightness=120, green_percent=28,
                points=1, land=[dict(code=1, cells=1)], drainage=[dict(code=2, cells=1)], survey_years=[],
                low_m=20, median_m=25, high_m=30, slope_deg=3, weather=report["weather"][1], stations=report["stations"],
            ),
        )
        catalog = folder / "catalog.json"
        catalog.write_text(json.dumps(dict(property_key=folder.name, model_url="/app/private.glb", overlays=[item])))
        approval = Approval(
            year=photo.captured_date.year, property_id=prop.id, property_key=folder.name,
            revision=(folder / "current").read_text().strip(), catalog=checksum(catalog.read_bytes()),
            photo_locks=[photo_lock(photo.source_hash, web.checksum, photo.lat, photo.lng)], tiles={},
        )
        published = tmp_path / "public"
        result = export_library(db, approval, root, root, folder, published)
        assert result == dict(photos=1, overlays=1, tiles=0)
        body = (published / "library.json").read_text()
        document = json.loads(body)
        assert set(document) == {"year", "images", "report", "captures", "overlays"}
        assert document["report"] == report
        capture, = document["captures"]
        assert capture["lat"] == round(photo.lat, 6) and capture["lng"] == round(photo.lng, 6)
        assert set(capture) == {"lat", "lng", "src", "thumb"}
        for secret in (photo.id, photo.notes, photo.source_filename, photo.source_hash, folder.name, reference,
                       web.path, web.checksum, "internal-id", "Hidden operator", "private.glb", "Manuelt funn"):
            assert secret not in body
        for image in published.rglob("*.webp"):
            assert b"Hidden photographer" not in image.read_bytes()
            with Image.open(image) as rendered:
                assert not rendered.getexif() and not {"icc_profile", "exif", "xmp"}.intersection(rendered.info)
        with pytest.raises(FileExistsError):
            export_library(db, approval, root, root, folder, published)

        def reject(name, **change):
            out = tmp_path / name
            with pytest.raises(ValueError):
                export_library(db, approval.model_copy(update=change), root, root, folder, out)
            assert not (out / "library.json").exists()

        reject("other-year", year=approval.year + 1)
        reject("other-property", property_key="1" * 64)
        reject("other-report", revision="2" * 64)
        reject("other-catalog", catalog="3" * 64)
        reject("unlisted-tile", tiles={"0/1/0/0.webp": "4" * 64})
        previous = photo.lat
        photo.lat += 0.01
        db.flush()
        reject("moved")
        photo.lat = previous
        db.flush()
        approved_image = path.read_bytes()
        path.write_bytes(b"changed after review")
        reject("changed")
        path.write_bytes(approved_image)
        membership = db.scalar(select(FarmMembership).filter_by(farm_id=prop.farm_id, user_id=prop.user_id))
        membership.status = "revoked"
        db.flush()
        reject("wrong-owner")
        assert (published / "library.json").read_text() == body


def test_wrong_property_or_inactive_membership_cannot_read(client, prepared):
    from app.database import SessionLocal
    from app.models import Farm, FarmMembership, Photo, Property

    _, manifest = prepared
    with SessionLocal() as db:
        photo = db.get(Photo, manifest["photo_sources"][0]["photo_id"])
        prop = db.get(Property, photo.property_id)
        prop.bnr += 9000
        db.commit()
        assert client.get(URL).status_code == 404
        prop.bnr -= 9000
        other = Farm(name="Testgård")
        db.add(other)
        db.flush()
        db.add(FarmMembership(farm_id=other.id, user_id=prop.user_id, role="owner", status="active"))
        member = db.scalar(select(FarmMembership).filter_by(farm_id=prop.farm_id, user_id=prop.user_id))
        member.status = "revoked"
        db.commit()
        assert client.get(URL).status_code == 404


def test_other_signed_in_owner_never_receives_first_farms_images(client, prepared, monkeypatch):
    from app.config import get_settings
    from app.database import SessionLocal
    from app.models import Farm, FarmMembership, Property, User

    assert client.get(URL).status_code == 200
    client.post("/api/v1/admin/logout")
    with SessionLocal() as db:
        other = User(full_name="Eksternt testbruk", email="other-farm@example.test")
        farm = Farm(name="Separat testgård")
        db.add_all([other, farm])
        db.flush()
        db.add(FarmMembership(farm_id=farm.id, user_id=other.id, role="owner", status="active"))
        db.add(Property(farm_id=farm.id, user_id=other.id, komm="0000", gnr=70, bnr=20, fnr=0))
        db.commit()
        monkeypatch.setattr(get_settings(), "admin_user_id", other.id)

    assert client.post("/api/v1/admin/login", json={"code": "test-admin-code"}).status_code == 200
    assert client.get(URL).status_code == 404
    assert client.get("/api/v1/library/catalog").json()["overlays"] == []


def test_stale_photo_and_wrong_pairs_fail_closed(client, prepared):
    from app.database import SessionLocal
    from app.models import PhotoAsset

    folder, manifest = prepared

    def rejected():
        response = client.get(URL)
        assert response.status_code == 409
        assert "no-store" in response.headers["cache-control"]
        assert folder.name not in response.text and "webp" not in response.text

    first, second = manifest["ortho_sources"]
    for field in ("day", "source_sha256", "preview_sha256"):
        saved = first[field]
        first[field] = second[field]
        publish(folder, manifest)
        rejected()
        first[field] = saved
    original = manifest["report"]["pair"]["metrics"]
    original["stable"] = 12
    publish(folder, manifest)
    rejected()
    original["stable"] = 0
    samples = manifest["report"]["pair"]["samples"]
    data = samples["data"]
    samples["data"] = data[:-4]
    publish(folder, manifest)
    rejected()
    samples["data"] = data
    publish(folder, manifest)
    current = (folder / "current").read_text()
    (folder / "current").write_text("../current")
    rejected()
    (folder / "current").write_text(current)
    preview = folder / (first["preview_sha256"] + ".webp")
    data = preview.read_bytes()
    preview.write_bytes(b"changed")
    rejected()
    preview.write_bytes(data)
    assert client.get(URL).status_code == 200
    with SessionLocal() as db:
        asset = db.scalar(select(PhotoAsset).filter_by(kind="original", photo_id=manifest["photo_sources"][0]["photo_id"]))
        asset.checksum = "0" * 64
        db.commit()
    rejected()

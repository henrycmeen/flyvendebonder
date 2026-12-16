"""Prepare a reviewed release offline. This command does not activate it or open a port."""

import argparse
import json
import os
import sqlite3
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.services.published_library import Approval, export_library


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("approval", "catalogue", "reports", "storage", "media", "output"):
        parser.add_argument("--" + name, required=True, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    uri = args.catalogue.resolve(strict=True).as_uri() + "?mode=ro"

    def connect():
        connection = sqlite3.connect(uri, uri=True)
        connection.execute("PRAGMA query_only=1")
        connection.execute("BEGIN")
        return connection

    engine = create_engine("sqlite://", creator=connect)
    try:
        approval = Approval.model_validate_json(args.approval.read_bytes())
        with Session(engine, autoflush=False) as db:
            result = export_library(db, approval, args.reports.resolve(strict=True),
                                    args.storage, args.media, args.output)
        print(json.dumps(result))
    except Exception as exc:
        # Do not echo a path, approval, SQL parameters or validation input to deployment logs.
        raise SystemExit(f"Kunne ikke klargjøre lesekopien ({type(exc).__name__}). Ingen aktivering.") from None
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()

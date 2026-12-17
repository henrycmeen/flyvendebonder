"""Interactive local integration test. Two loopback sites and no production login provider."""

import argparse
import contextlib
import os
import py_compile
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path

import uvicorn

from archive import application
from fixture import fixtures, Provider


@contextlib.contextmanager
def serve(app, port):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", port))
        server = uvicorn.Server(uvicorn.Config(
            app, access_log=False, log_level="critical", ws="none", proxy_headers=False,
        ))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(300):
                if server.started:
                    break
                time.sleep(0.01)
            if not server.started:
                raise RuntimeError("Testserveren startet ikke")
            yield
        finally:
            server.should_exit = True
            thread.join(5)


def local_route():
    if zipfile.is_zipfile(sys.argv[0]):
        with zipfile.ZipFile(sys.argv[0]) as bundle:
            return bundle.read("local-route").decode()
    root = Path(__file__).resolve().parents[3]
    config = (root / "scripts/caddy/flyvendebonder.Caddyfile.snippet").read_text()
    config = config[config.index("\troute {"):config.index("\t\t@site path")]
    config = config[:config.index("\t\thandle /api/v1/health")] + config[config.index("\t\t@publication"):]
    config = config.replace("{$HOME}/srv/www/flyvendebonder/app/reader", "__READER__")
    config = config.replace("{$HOME}/srv/apps/flyvendebonder/published/current", "__PUBLISHED__")
    config = config.replace("\t\t@write", (root / "apps/archive-reader/archive.caddy").read_text() + "\n\t\t@write")
    # The dynamic map and photo tests must never send a viewport to an external site.
    config = config.replace(" https://*.tile.openstreetmap.org https://server.arcgisonline.com", "")
    if "8787" in config or "{$HOME}" in config or "https://" in config or "img-src 'self' data:;" not in config:
        raise RuntimeError("Ukjent konfigurasjon")
    return ("{\n admin off\n auto_https off\n persist_config off\n}\n"
            "http://localhost:41739 {\n bind 127.0.0.1\n" + config + "\n respond 404\n }\n}\n")


def build_preview(output):
    """Freeze only the loopback test runner and its restricted route, independent of checkout."""
    here = Path(__file__).resolve().parent
    modules = {"__main__": here / "preview.py", "fixture": here / "fixture.py",
               "archive": here.parent / "archive.py", "prepare": here.parent / "prepare.py"}
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(output, "x", zipfile.ZIP_DEFLATED) as bundle:
        for name, source in modules.items():
            compiled = Path(tmp) / (name + ".pyc")
            py_compile.compile(str(source), cfile=str(compiled), dfile=name + ".py", doraise=True)
            bundle.write(compiled, compiled.name)
        bundle.writestr("local-route", local_route())


def stop(*_):
    raise KeyboardInterrupt()


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("--build-preview", type=Path)
    parser.add_argument("reader", type=Path, nargs="?")
    parser.add_argument("published", type=Path, nargs="?")
    args = parser.parse_args()
    if args.build_preview and not args.reader and not args.published:
        build_preview(args.build_preview)
        return
    if args.build_preview or not args.reader or not args.published:
        parser.error("Velg --build-preview FIL eller angi leserbygg og publisert katalog.")
    if not (args.published / "library.json").is_file() or not (args.reader / "index.html").is_file():
        raise ValueError("Mangler leserbygg eller offentlig bibliotek")
    for sig in (signal.SIGHUP, signal.SIGTERM):
        signal.signal(sig, stop)
    with tempfile.TemporaryDirectory(prefix="fb-preview-") as temp:
        work = Path(temp).resolve(strict=True)
        scope, digest, package = fixtures(work)
        provider = Provider("http://localhost:41739", "http://127.0.0.1:41741")
        archive = application(provider.policy(scope, digest), package)
        config = work / "Caddyfile"
        route = local_route()
        for token, folder in [("__READER__", args.reader.resolve()), ("__PUBLISHED__", args.published.resolve())]:
            if not all(c.isalnum() or c in "/._- " for c in str(folder)):
                raise ValueError("Ugyldig sti for lokal prøve")
            route = route.replace(token, f'"{folder}"')
        config.write_text(route)
        with serve(provider.app, 41741), serve(archive, 41740):
            proc = subprocess.Popen(
                ["/opt/homebrew/bin/caddy", "run", "--config", str(config)],
                env={"HOME": temp, "PATH": "/opt/homebrew/bin:/usr/bin:/bin"}, cwd=temp,
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            try:
                time.sleep(0.5)
                if proc.poll() is not None:
                    raise RuntimeError("Kontroller om port 41739 er opptatt")
                print("Lokal prøve på http://localhost:41739/app/ · Arkivet bruker bare testbilder. Avslutt med Ctrl+C.", flush=True)
                proc.wait()
            finally:
                if proc.poll() is None:
                    proc.terminate()
                proc.wait(timeout=5)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass

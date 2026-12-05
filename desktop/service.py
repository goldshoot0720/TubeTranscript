"""Run the existing API on a private loopback port for the desktop process."""
import errno
import os
import re
import shutil
import socket
import sys
import tempfile
import threading
from pathlib import Path

import uvicorn

from app import app, JOBS_DIR, MAX_JOBS


def import_web_history():
    folder = os.environ.get("TUBETRANSCRIPT_IMPORT_JOBS")
    if not folder or Path(folder).resolve() == JOBS_DIR.resolve():
        return
    results = sorted(Path(folder).glob("*/result.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    for source in results[:MAX_JOBS]:
        if not re.fullmatch(r"[a-f0-9]{12}", source.parent.name):
            continue
        target = JOBS_DIR / source.parent.name
        if (target / "result.json").exists():
            continue
        with tempfile.TemporaryDirectory(dir=JOBS_DIR.parent) as tmp:
            shutil.copy2(source, Path(tmp) / "result.json")
            os.utime(tmp, (source.stat().st_mtime, source.stat().st_mtime))
            try:
                Path(tmp).rename(target)
            except OSError as exc:
                if exc.errno not in (errno.EEXIST, errno.ENOTEMPTY):
                    raise


if __name__ == "__main__":
    import_web_history()
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", loop="asyncio", http="h11", ws="none"))

        def watch_parent():
            sys.stdin.buffer.read()
            server.should_exit = True

        threading.Thread(target=watch_parent, daemon=True).start()
        print(listener.getsockname()[1], flush=True)
        server.run(sockets=[listener])

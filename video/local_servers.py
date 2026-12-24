"""Starts a group server and a ski-day server on this machine for filming, so nothing reaches the live ones.

  python3 video/local_servers.py http://localhost:5199

Prints one line with the token of a new, empty account, then runs until it is stopped.
The site must be built with VITE_LIVE_URL=http://localhost:8787 VITE_DAY_URL=http://localhost:8788/day
"""
import os
import pathlib
import secrets
import sys
import tempfile
import threading

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

site = sys.argv[1]
data = tempfile.mkdtemp(prefix="skimap-film-")
os.environ.update(LIVE_PORT="8787", LIVE_ORIGINS=site, DAY_PORT="8788", DAY_ORIGINS=site, DAY_DATA=data,
                  DAY_SECRET=secrets.token_hex(16), DAY_EXPORT_TOKEN=secrets.token_hex(16), DAY_NIGHTLY="")
os.environ.pop("DAY_GITHUB_TOKEN", None)

from day import server as day  # noqa: E402  (the settings above come first)
from day.store import DayStore  # noqa: E402
from live import server as live  # noqa: E402

store = DayStore(data, os.environ["DAY_SECRET"].encode(), [], editors=[], max_uploads=100, resorts=[])
print("token", store.new_session(store.create_account("127.0.0.1")), flush=True)
threading.Thread(target=live.main, daemon=True).start()
day.main()

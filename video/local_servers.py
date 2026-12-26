"""Starts a group server and a ski-day server on this machine for filming, so nothing reaches the live ones.

  python3 video/local_servers.py http://localhost:5199 [day.gpx ...]

Prints the token of a new account, with these ski days in it if there are any, and the token of an empty one, then runs until it is stopped.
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
from day.clean import clean_day  # noqa: E402
from day.gpx import first_day, parse_gpx  # noqa: E402
from day.resorts import load_resorts  # noqa: E402
from day.store import DayStore  # noqa: E402
from live import server as live  # noqa: E402

store = DayStore(data, os.environ["DAY_SECRET"].encode(), [], editors=[], max_uploads=100, resorts=load_resorts())
account = store.create_account("127.0.0.1")
for file in sys.argv[2:]:
    data = pathlib.Path(file).read_bytes()
    segments = parse_gpx(data)
    store.add_upload(account, "127.0.0.1", data, clean_day(segments, store.resorts), date=first_day(segments))
print("token", store.new_session(account), flush=True)
print("empty", store.new_session(store.create_account("127.0.0.1")), flush=True)
threading.Thread(target=live.main, daemon=True).start()
day.main()

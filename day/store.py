"""sqlite storage for "add your day": accounts, sessions, passkeys, uploads, reports, export.

Everything here is fed by untrusted input: all SQL is parameterised, and the only ids that
reach a file path are this store's own random upload ids. Nothing identifying is stored in
clear: a Google `sub`, a client IP and the fingerprints of an upload (its file hash and its
time-place keys, for the duplicate check) are kept only as HMACs with the server secret, a session
token only as its sha256. Staff actions on reports are logged with an integer time (the action log); the
log also holds account link and merge rows (visitors' too), likewise with an integer time. The one exception is a web push endpoint, which must be kept
as it is to be used, and is dropped with its account: an owner's, for the owner notifications (`push_subs`), and that of
anyone who asked to be told when their day is on the map (`day_push`). A name is kept only when the person gives
their account one (day/people.py). What skiers say about the snow is kept without a person (day/snow.py). The ids of uploads wait
in `day_waiting`, without a time, until the map holds them and their person was told (`on_map`: the map holds it, nobody
was told yet). What a push to such a device was about waits next to it for at most a day. Dates are
YYYY-MM-DD in UTC; no clock time is stored apart from the integer expiry of sessions and challenges and the integer
time of a waiting push note.
"""
import base64
import gzip
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import shutil
import sqlite3
import threading
import time
import zlib
from datetime import datetime, timedelta, timezone

from .clean import season_of
from .consts import AREA_ID, PRIORITY_MAX, SAFE_ORIG, SEGMENT_TARGET, TRACK_TARGET
from .decisions import DecisionsMixin
from .errors import StoreError
from .fingerprint import fingerprint
from .gpx import PLAIN_HEAD, GpxError, first_day, parse_gpx, plain_gpx
from .names import NAMES_PER_ACCOUNT, NAMES_PER_IP, NamesMixin
from .pacestore import PaceMixin
from .people import PeopleMixin
from .removed import RemovedMixin
from .snow import SNOW_SCHEMA, SnowMixin
from .stops import VERSION as STOPS_VERSION, corrected, overlap, stops_of
from .studio import StudioMixin
from .tracks import TracksMixin, track_km

DUPLICATE_SHARE = 0.8  # of a new day's time-place keys that one earlier upload also has: the same recording

log = logging.getLogger(__name__)

UPLOADS_PER_ACCOUNT = 100
UPLOADS_PER_IP = 150
ADD_KEY_TTL_S = 365 * 86400  # the key the iPhone shortcut sends instead of a session ends this long after its last use
ACCOUNTS_PER_IP = 30  # new ones a day: a whole ski camp on one Wi-Fi, or many phones behind one address of their network
REPORTS_PER_ACCOUNT = 20
# A report takes a visitor's track off the map at once, but only this many a day: from one account, from one
# address, on the whole site. Any more wait for an owner or editor, so nobody can empty the map.
HIDES_PER_ACCOUNT = 3
HIDES_PER_IP = 3
HIDES_PER_DAY = 10
CHALLENGE_TTL_S = 300
SESSION_TTL_S = 180 * 86400
STAFF_SESSION_TTL_S = 30 * 86400  # owners and editors sign in more often
FRESH_SIGN_IN_S = 600  # linking a sign-in method needs a session this young
SEGMENT_TARGET_MAX = 64
MIN_FREE_BYTES = 500 * 1024 * 1024  # no uploads below this: a full disk would stop everything
LEFT_BIN_TTL_S = 30 * 86400  # how long the days of a staff member who deleted their account stay in the bin
BACKUP_TTL_S = 60 * 86400  # how long a re-clean can be reverted (reclean_backup)
ORPHAN_AGE_S = 3600
DELETED_FILE = "deleted.txt"
ORPHANS_MAX = 5  # a crash leaves one original without a row; many mean the database is not the one they belong to
GONE_TTL_S = 60 * 86400  # how long the id of a part deleted for good is told to the build
# `day-<part id>` of every visitor part that is off the map: hidden, binned, hidden by its owner, or
# deleted for good in the last GONE_TTL_S. Part ids only: the build and the public list both read it.
OFF_MAP_PARTS = (
    "select 'day-'||p.id from parts p join uploads u on u.id=p.upload left join tracks t on t.id='day-'||u.id "
    "where p.hidden=1 or u.user_hidden=1 or coalesce(t.state,'map')!='map' "
    "union select 'day-'||id from gone_parts where id not in (select id from parts)")
DELETED = "deleted"  # reports of a deleted account are kept under this id
REASONS = {
    "descent": {"not_skiing", "gps_error", "wrong_place", "duplicate"},
    "segment": {"wrong_steepness", "not_a_run", "other"},
    "track": {"not_skiing", "gps_error", "wrong_place", "duplicate"},
}
SKI_DATE = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)
SKI_DATE_MIN = "2000-01-01"  # MIN_DAY in the app (frontend/src/day/dayDate.ts)
TRACK_ACTIONS = ("hide", "restore", "accept", "official", "dismiss")


SCHEMA = """
create table if not exists accounts(
  id text primary key, created text not null, google text unique, name text);
create table if not exists sessions(
  hash text primary key, account text not null, expires integer not null);
create table if not exists add_keys(
  hash text primary key, account text not null, made text not null, used integer not null, days integer not null default 0);
create table if not exists credentials(
  id blob primary key, account text not null, cose blob not null, sign_count integer not null);
create table if not exists challenges(
  hash text primary key, kind text not null, expires integer not null);
create table if not exists uploads(
  id text primary key, account text not null, added text not null, season text not null, user_hidden integer not null default 0,
  date text);
-- `parts.official`: a person approved this run, so a report on it waits for one. The Official mark of a file, which
-- only the Official button gives, is `tracks.official`.
create table if not exists parts(
  id text primary key, upload text not null, n integer not null, points text not null,
  official integer not null default 0, hidden integer not null default 0);
create index if not exists parts_upload on parts(upload);
create table if not exists fingerprints(
  upload text not null, kind text not null, value text not null);
create index if not exists fingerprints_kv on fingerprints(kind, value);
create index if not exists fingerprints_upload on fingerprints(upload);
create table if not exists reports(
  account text not null, kind text not null, target text not null, reason text not null,
  resolved integer not null default 0,
  primary key(account, kind, target));
create table if not exists gone_parts(
  id text primary key, at integer not null);
create table if not exists hidden_tracks(
  name text primary key);
create table if not exists push_subs(
  account text not null, endpoint text primary key);
create table if not exists day_push(
  endpoint text primary key, account text not null);
create table if not exists day_waiting(
  upload text primary key, on_map integer not null default 0);
create table if not exists push_notes(
  endpoint text not null, kind text not null, at integer not null);
create index if not exists push_notes_endpoint on push_notes(endpoint);
create table if not exists priority(
  pos integer primary key autoincrement, area text not null unique);
create table if not exists log(
  id integer primary key autoincrement, at integer not null, account text not null, role text not null,
  action text not null, kind text not null, target text not null,
  before text, after text, undone integer not null default 0, note integer not null default 0);
create table if not exists tracks(
  id text primary key, source text not null, orig text not null, path text, sha text,
  resort text, skier text, date text, state text not null, was text,
  checked integer not null default 0, edits text, points integer, bbox text,
  added text not null, changed integer, warn text, official integer not null default 0);
create index if not exists tracks_resort on tracks(resort, state);
drop index if exists tracks_sha;
create index if not exists tracks_sha_idx on tracks(sha) where sha is not null;
create table if not exists decisions(
  id text primary key, shape text not null, resort text, seg text, version text,
  accept integer not null default 0, hide integer not null default 0,
  run text, signed integer, grade integer, active integer not null default 1,
  added text not null, changed integer);
create table if not exists name_ideas(
  id integer primary key autoincrement, account text not null, area text not null, name text not null,
  lat real not null, lon real not null, near text not null, added text not null, unique(account, area));
create table if not exists area_names(
  area text primary key, name text not null, lat real not null, lon real not null, near text not null);
create table if not exists meta(key text primary key, value text not null);
create table if not exists limits(
  kind text not null, key text not null, day text not null, n integer not null,
  primary key(kind, key, day));
"""


# `uploads.summary` holds what the person's own list shows of a day (length and sketch); it is worked out again
# whenever the points change, whoever changes them.
SUMMARY_TRIGGERS = "".join(
    f"create trigger if not exists summary_{when} after {when} on parts begin "
    f"update uploads set summary=null where id={row}.upload; end;"
    for when, row in (("insert", "new"), ("delete", "old"), ("update", "new"))).replace(
    "after update on", "after update of points on")


# The same for `uploads.pace`, the day's speeds beside the planner's (day/pace.py).
PACE_TRIGGERS = SUMMARY_TRIGGERS.replace("summary", "pace")


def _ref(value):
    """A short name for a secret-like id or a track's name: tells two apart, and does not give it away."""
    return hashlib.sha256(value if isinstance(value, bytes) else value.encode("utf-8")).hexdigest()[:16]


def locked(fn):
    def wrapper(self, *a, **kw):
        with self._lock:
            return fn(self, *a, **kw)
    wrapper.__name__ = fn.__name__
    wrapper.__doc__ = fn.__doc__
    return wrapper


class DayStore(StudioMixin, TracksMixin, RemovedMixin, DecisionsMixin, NamesMixin, PaceMixin, PeopleMixin,
               SnowMixin):
    def __init__(self, path, secret, owners, clock=time.time, max_uploads=20000, editors=(),
                 resorts=None, prune_push=True):
        self.path = path
        self._secret = secret
        self._owners = set(owners)
        self._editors = set(editors)
        self._resorts = list(resorts) if resorts else []
        self._clock = clock
        self._max_uploads = max_uploads
        self._lock = threading.RLock()
        self._originals = os.path.join(path, "originals")
        os.makedirs(self._originals, exist_ok=True)
        self._db = sqlite3.connect(os.path.join(path, "day.db"), check_same_thread=False)
        self._db.execute("pragma journal_mode=wal")
        self._db.executescript(SCHEMA + SNOW_SCHEMA)
        if not any(r[1] == "note" for r in self._db.execute("pragma table_info(log)")):
            with self._db:  # a database made before log_note rows were marked
                self._db.execute("alter table log add column note integer not null default 0")
        if not any(r[1] == "warn" for r in self._db.execute("pragma table_info(tracks)")):
            with self._db:  # a database made before the studio's per-track warnings
                self._db.execute("alter table tracks add column warn text")
        if not any(r[1] == "km" for r in self._db.execute("pragma table_info(tracks)")):
            with self._db:  # a database made before the studio listed each track's length
                self._db.execute("alter table tracks add column km real")
        if not any(r[1] == "official" for r in self._db.execute("pragma table_info(tracks)")):
            with self._db:  # a database made when approving a file also made it official: no file keeps the mark
                self._db.execute("alter table tracks add column official integer not null default 0")
        if not any(r[1] == "user_hidden" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # a database made before people could hide their own day
                self._db.execute("alter table uploads add column user_hidden integer not null default 0")
        if not any(r[1] == "date" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # a database made before the date of the ski day was kept: backfill_dates fills it
                self._db.execute("alter table uploads add column date text")
        if not any(r[1] == "summary" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # a database made before the list's numbers were kept
                self._db.execute("alter table uploads add column summary text")
        if not any(r[1] == "restored" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # a database made before the studio showed what the cleaning removed (day/removed.py)
                self._db.execute("alter table uploads add column restored text")
                self._db.execute("alter table uploads add column cleaned text")
        if not any(r[1] == "on_map" for r in self._db.execute("pragma table_info(day_waiting)")):
            with self._db:  # a database made before the list of days followed the published map
                self._db.execute("alter table day_waiting add column on_map integer not null default 0")
        if not any(r[1] == "added" for r in self._db.execute("pragma table_info(credentials)")):
            with self._db:  # a database made before passkeys could be listed and removed
                self._db.execute("alter table credentials add column added text")
        if not any(r[1] == "pace" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # a database made before people had their own speeds
                self._db.execute("alter table uploads add column pace text")
                self._db.execute("alter table uploads add column pace_key text")
                self._db.execute("alter table uploads add column not_mine integer not null default 0")
                self._db.execute("alter table accounts add column pace_off integer not null default 0")
        if not any(r[1] == "name" for r in self._db.execute("pragma table_info(accounts)")):
            with self._db:  # a database made before people could give their account a name
                self._db.execute("alter table accounts add column name text")
        if not any(r[1] == "stops" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # a database made before the stops of a day were told
                self._db.execute("alter table uploads add column stops text")
        if not any(r[1] == "stop_fixes" for r in self._db.execute("pragma table_info(uploads)")):
            with self._db:  # [[start, end, kind]]: what the person said a stop was
                self._db.execute("alter table uploads add column stop_fixes text")
        self._db.executescript(SUMMARY_TRIGGERS + PACE_TRIGGERS)
        # a database made by the first version has push_subs.added (not null): fill it, never read it
        self._push_added = any(r[1] == "added" for r in self._db.execute("pragma table_info(push_subs)"))
        if prune_push:
            with self._db:  # a former owner's devices are not pushed to (and not kept)
                marks = ",".join("?" * len(self._owners))
                self._db.execute("delete from push_subs where account not in (%s)" % marks, tuple(self._owners))
                self._drop_orphan_notes()
        self.backfill_tracks()

    @property
    def resorts(self):
        """The resort list (as day/resorts.py load_resorts gives it) the store names resorts from."""
        return self._resorts

    # helpers (call with the lock held)
    def _now(self):
        return int(self._clock())

    def _today(self):
        return datetime.fromtimestamp(self._now(), timezone.utc).strftime("%Y-%m-%d")

    def _hmac(self, purpose, value):
        return hmac.new(self._secret, purpose + value.encode("utf-8"), hashlib.sha256).hexdigest()

    @staticmethod
    def _sha(data):
        return hashlib.sha256(data).hexdigest()

    def _count(self, kind, key):
        row = self._db.execute(
            "select n from limits where kind=? and key=? and day=?", (kind, key, self._today())).fetchone()
        return row[0] if row else 0

    def _bump(self, kind, key):
        self._db.execute(
            "insert into limits(kind, key, day, n) values(?,?,?,1) "
            "on conflict(kind, key, day) do update set n = n + 1", (kind, key, self._today()))

    def _purge_old_limits(self):
        self._db.execute("delete from limits where day < ?", (self._today(),))

    def ping(self):
        """Can the database answer? For the health check: False also when it stays busy for seconds."""
        if not self._lock.acquire(timeout=5):
            return False
        try:
            self._db.execute("select count(*) from meta").fetchone()
            return True
        except sqlite3.Error:
            return False
        finally:
            self._lock.release()

    def free_bytes(self):
        return shutil.disk_usage(self.path).free

    def close(self):
        with self._lock:
            self._db.close()

    @locked
    def get_meta(self, key):
        row = self._db.execute("select value from meta where key=?", (key,)).fetchone()
        return row[0] if row else None

    @locked
    def set_meta(self, key, value):
        with self._db:
            self._db.execute("insert or replace into meta(key, value) values(?, ?)", (key, value))

    # accounts and sessions
    def _new_account(self, ip, google=None):
        ip_key = self._hmac(b"ip:", ip)
        if self._count("account", ip_key) >= ACCOUNTS_PER_IP:
            raise StoreError(429, "account_limit")
        account = secrets.token_urlsafe(16)
        with self._db:
            self._purge_old_limits()
            self._db.execute("insert into accounts(id, created, google) values(?,?,?)",
                             (account, self._today(), google))
            self._bump("account", ip_key)
        return account

    @locked
    def create_account(self, ip):
        return self._new_account(ip)

    @locked
    def account_for_google(self, sub, ip):
        key = self._hmac(b"google:", sub)
        row = self._db.execute("select id from accounts where google=?", (key,)).fetchone()
        return row[0] if row else self._new_account(ip, key)

    @locked
    def account_by_google(self, sub):
        """The account holding this Google id, or None (never creates one)."""
        row = self._db.execute("select id from accounts where google=?", (self._hmac(b"google:", sub),)).fetchone()
        return row[0] if row else None

    @locked
    def set_google(self, account, sub):
        key = self._hmac(b"google:", sub)
        (held,) = self._db.execute("select google from accounts where id=?", (account,)).fetchone()
        if held == key:
            return
        if held is not None:
            raise StoreError(409, "google_already_linked")
        with self._db:
            self._db.execute("update accounts set google=? where id=?", (key, account))

    @locked
    def sign_in_methods(self, account):
        (passkeys,) = self._db.execute("select count(*) from credentials where account=?", (account,)).fetchone()
        (google,) = self._db.execute("select google from accounts where id=?", (account,)).fetchone()
        return {"passkeys": passkeys, "google": google is not None}

    @locked
    def survivor(self, a, b):
        """(keep, gone) for merging two accounts: staff is kept (its role hangs on its id), else `a`."""
        if self.role_of(a) and self.role_of(b):
            raise StoreError(409, "staff_account")
        return (b, a) if self.role_of(b) else (a, b)

    @locked
    def merge_accounts(self, keep, gone):
        """Move everything of `gone` to `keep` and delete `gone`, in one transaction."""
        if keep == gone:
            return keep
        if self.role_of(gone):
            raise StoreError(409, "staff_account")
        (keep_google,) = self._db.execute("select google from accounts where id=?", (keep,)).fetchone()
        (gone_google,) = self._db.execute("select google from accounts where id=?", (gone,)).fetchone()
        if keep_google is not None and gone_google is not None and keep_google != gone_google:
            raise StoreError(409, "google_already_linked")
        with self._db:
            self._db.execute("update accounts set google=null where id=?", (gone,))  # unique: clear before setting
            if keep_google is None and gone_google is not None:
                self._db.execute("update accounts set google=? where id=?", (gone_google, keep))
            for table in ("uploads", "credentials", "push_subs", "day_push", "add_keys"):
                self._db.execute("update %s set account=? where account=?" % table, (keep, gone))
            # switched off in one of the two: off, and nothing kept
            self._db.execute("update accounts set pace_off=max(pace_off, (select pace_off from accounts where id=?)) "
                             "where id=?", (gone, keep))
            self._drop_pace_when_off(keep)
            self._db.execute("update accounts set name=coalesce(name, (select name from accounts where id=?)) where id=?",
                             (gone, keep))
            self._trim_day_push(keep)
            self._db.execute("update or ignore reports set account=? where account=?", (keep, gone))
            self._db.execute("delete from reports where account=?", (gone,))
            self._db.execute("update or ignore name_ideas set account=? where account=?", (keep, gone))
            self._db.execute("delete from name_ideas where account=?", (gone,))
            self._db.execute("delete from sessions where account=?", (gone,))
            self._db.execute("delete from accounts where id=?", (gone,))
            self.log_note(keep, "merge", "account", gone, role=self.role_of(keep) or "visitor")
        return keep

    @locked
    def new_session(self, account):
        token = secrets.token_urlsafe(32)
        with self._db:
            self._db.execute("delete from sessions where expires <= ?", (self._now(),))
            self._db.execute("insert into sessions(hash, account, expires) values(?,?,?)",
                             (self._sha(token.encode()), account, self._now() + SESSION_TTL_S))
        return token

    @locked
    def account_for_token(self, token):
        if not isinstance(token, str):
            return None
        row = self._db.execute("select account, expires from sessions where hash=?",
                               (self._sha(token.encode()),)).fetchone()
        if not row or row[1] <= self._now():
            return None
        if self.role_of(row[0]) and row[1] - SESSION_TTL_S + STAFF_SESSION_TTL_S <= self._now():
            return None
        return row[0]

    @locked
    def session_age(self, token):
        """Seconds since the session was made, or None for an unknown or expired token.
        (Expiry is set once at creation and never extended, so the age follows from it.)"""
        if not isinstance(token, str):
            return None
        row = self._db.execute("select expires from sessions where hash=?", (self._sha(token.encode()),)).fetchone()
        if not row or row[0] <= self._now():
            return None
        return self._now() - (row[0] - SESSION_TTL_S)

    @locked
    def end_session(self, token):
        with self._db:
            self._db.execute("delete from sessions where hash=?", (self._sha(str(token).encode()),))

    @locked
    def end_sessions(self, account, keep=None):
        """Sign the account out on every device, except the one whose token is `keep`. Its key for adding days ends too."""
        self.drop_add_key(account)
        with self._db:
            self._db.execute("delete from sessions where account=? and hash!=?",
                             (account, self._sha(keep.encode()) if keep else ""))

    @locked
    def delete_account(self, account):
        ids = [r[0] for r in self._db.execute("select id from uploads where account=?", (account,))]
        if self.role_of(account):  # staff leaving: their days go to the bin, not away
            for uid in ids:
                try:
                    self.track_action(account, "day-" + uid, "bin", {})
                except StoreError:  # already binned
                    pass
            ids = []
        with self._db:
            self._db.execute("delete from day_waiting where upload in (select id from uploads where account=?)",
                             (account,))
            for uid in ids:
                self._drop_upload_rows(uid)
                self._db.execute("delete from uploads where id=?", (uid,))
            # a descent the account's report hid stays hidden and in the owner's list: keep the report
            # under a fixed id (a clash with another deleted account's report just drops the copy)
            self._db.execute("update or ignore reports set account=? where account=? and kind in ('descent','track')",
                             (DELETED, account))
            self._db.execute("delete from reports where account=?", (account,))
            self._db.execute("delete from name_ideas where account=?", (account,))
            self._db.execute("delete from sessions where account=?", (account,))
            self._db.execute("delete from credentials where account=?", (account,))
            self._db.execute("delete from add_keys where account=?", (account,))
            self._db.execute("delete from push_subs where account=?", (account,))
            self._db.execute("delete from day_push where account=?", (account,))
            self._drop_orphan_notes()
            self._db.execute("delete from accounts where id=?", (account,))
        for uid in ids:
            self._remove_original(uid)
        self._note_deleted(uploads=ids, account=account)

    # the key of the iPhone shortcut
    @locked
    def new_add_key(self, account):
        """A new key that can add days to this account and nothing else; the one before it ends. Only its hash is kept,
        so it can be shown this once."""
        key = secrets.token_urlsafe(32)
        self.drop_add_key(account)
        with self._db:
            self._db.execute("insert into add_keys(hash, account, made, used) values(?,?,?,?)",
                             (self._sha(key.encode()), account, self._today(), self._now()))
        return key

    @locked
    def account_for_add_key(self, key):
        """(account, the hash it is stored under), or None for an unknown or expired key."""
        if not isinstance(key, str):
            return None
        hashed = self._sha(key.encode())
        row = self._db.execute("select account, used from add_keys where hash=?", (hashed,)).fetchone()
        if not row or row[1] <= self._now() - ADD_KEY_TTL_S:
            return None
        return row[0], hashed

    @locked
    def add_key_used(self, hashed):
        """The key added a day."""
        with self._db:
            self._db.execute("update add_keys set used=?, days=days+1 where hash=?", (self._now(), hashed))

    @locked
    def add_key_of(self, account):
        """What Account shows: {"made", "used", "days"}, `used` None until the first day; None without a key."""
        row = self._db.execute("select made, used, days from add_keys where account=? and used > ? order by rowid desc",
                               (account, self._now() - ADD_KEY_TTL_S)).fetchone()
        if not row:
            return None
        return {"made": row[0], "days": row[2],
                "used": datetime.fromtimestamp(row[1], timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if row[2] else None}

    @locked
    def drop_add_key(self, account):
        """Noted beside the database, so that a restored backup does not switch the key on again."""
        keys = [r[0] for r in self._db.execute("select hash from add_keys where account=?", (account,))]
        with self._db:
            self._db.execute("delete from add_keys where account=?", (account,))
        self._note_deleted(keys=keys)

    @locked
    def check_add_key_allowed(self, account, ip):
        """Read-only: raise 429 when today's attempts of the person or of this address are used up. The key has no limit of
        its own, but staff, who upload without limits when signed in, have the person's here: a key travels in a shortcut."""
        if (self._count("upload_account", account) >= UPLOADS_PER_ACCOUNT
                or self._count("upload_ip", self._hmac(b"ip:", ip)) >= UPLOADS_PER_IP):
            raise StoreError(429, "upload_limit")

    # passkey credentials and challenges
    @locked
    def add_credential(self, account, cred_id, cose_key, sign_count):
        with self._db:
            self._db.execute("insert into credentials(id, account, cose, sign_count, added) values(?,?,?,?,?)",
                             (bytes(cred_id), account, bytes(cose_key), int(sign_count), self._today()))

    @locked
    def passkeys(self, account):
        """[{"id", "added"}] in the order they were made; `added` is None for the oldest ones."""
        return [{"id": _ref(bytes(r[0])), "added": r[1]} for r in self._db.execute(
            "select id, added from credentials where account=? order by rowid", (account,))]

    @locked
    def remove_passkey(self, account, ref, keep=None):
        """Remove one passkey of the account and sign its other devices out (a lost phone may still be signed in).
        The last way to sign in stays."""
        ids = [r[0] for r in self._db.execute("select id from credentials where account=?", (account,))]
        gone = [i for i in ids if _ref(bytes(i)) == ref]
        if not gone:
            raise StoreError(404, "not_found")
        if len(ids) == 1 and not self.sign_in_methods(account)["google"]:
            raise StoreError(409, "last_sign_in")
        with self._db:
            self._db.execute("delete from credentials where id=?", (gone[0],))
        self.end_sessions(account, keep)

    @locked
    def credential(self, cred_id):
        row = self._db.execute("select account, cose, sign_count from credentials where id=?",
                               (bytes(cred_id),)).fetchone()
        return (row[0], bytes(row[1]), row[2]) if row else None

    @locked
    def update_sign_count(self, cred_id, n):
        with self._db:
            self._db.execute("update credentials set sign_count=? where id=?", (int(n), bytes(cred_id)))

    @locked
    def new_challenge(self, kind):
        challenge = secrets.token_bytes(32)
        with self._db:
            self._db.execute("delete from challenges where expires <= ?", (self._now(),))
            self._db.execute("insert into challenges(hash, kind, expires) values(?,?,?)",
                             (self._sha(challenge), kind, self._now() + CHALLENGE_TTL_S))
        return challenge

    @locked
    def take_challenge(self, kind, challenge):
        h = self._sha(bytes(challenge))
        row = self._db.execute("select kind, expires from challenges where hash=?", (h,)).fetchone()
        if not row:
            return False
        if row[0] != kind:
            return False
        with self._db:
            self._db.execute("delete from challenges where hash=?", (h,))
        return row[1] > self._now()

    # uploads
    def _original_path(self, upload_id):
        return os.path.join(self._originals, upload_id + ".gpx.gz")

    def _remember_gone(self, part_ids):
        """Call in the transaction that deletes parts: keeps their ids and the time, nothing else, so the
        next build knows the map is meant to lose them (the export's `removed`)."""
        self._db.executemany("insert or replace into gone_parts(id, at) values(?,?)",
                             [(i, self._now()) for i in part_ids])

    def _drop_upload_rows(self, upload_id):
        """Delete an upload's parts and every report (by anyone) that targets them."""
        self._remember_gone([r[0] for r in self._db.execute("select id from parts where upload=?", (upload_id,))])
        self._db.execute("delete from reports where kind='descent' and target in "
                         "(select id from parts where upload=?)", (upload_id,))
        self._db.execute("delete from reports where kind='track' and target=?", ("day-" + upload_id,))
        self._db.execute("delete from parts where upload=?", (upload_id,))
        self._db.execute("delete from tracks where id=?", ("day-" + upload_id,))
        self._db.execute("delete from fingerprints where upload=?", (upload_id,))
        self._db.execute("delete from day_waiting where upload=?", (upload_id,))
        if self._has_backups():  # the runs as they were before a re-clean go too
            self._db.execute("delete from reclean_backup where upload=?", (upload_id,))

    def _has_backups(self):
        return self._db.execute("select 1 from sqlite_master where type='table' and name='reclean_backup'").fetchone()

    def _fp_value(self, kind, value):
        return self._hmac(b"fp-" + kind.encode() + b":", str(value))

    def _fp_rows(self, upload_id, fp):
        rows = [(upload_id, "file", self._fp_value("file", fp.file))]
        rows += [(upload_id, "tp", self._fp_value("tp", k)) for k in sorted(fp.tp)]
        return rows

    def _is_duplicate(self, fp):
        """The same file, or the same recording: one stored upload has at least DUPLICATE_SHARE of
        this day's time-place keys."""
        if self._db.execute("select 1 from fingerprints where kind='file' and value=?",
                            (self._fp_value("file", fp.file),)).fetchone():
            return True
        if not fp.tp:
            return False
        keys = [self._fp_value("tp", k) for k in fp.tp]
        shared = {}
        for i in range(0, len(keys), 500):  # stay under sqlite's variable limit
            chunk = keys[i:i + 500]
            for upload, n in self._db.execute(
                    "select upload, count(*) from fingerprints where kind='tp' and value in (%s) "
                    "group by upload" % ",".join("?" * len(chunk)), chunk):
                shared[upload] = shared.get(upload, 0) + n
        return any(n / len(keys) >= DUPLICATE_SHARE for n in shared.values())

    def backfill_fingerprints(self, clean):
        """Fingerprint uploads that have no time-place keys yet (stored before the duplicate check
        existed, or fingerprinted by an earlier version of it), from their originals; an upload's
        older fingerprint rows are replaced in the same transaction.
        `clean(original_bytes)` returns a cleaned day; an upload it cannot read is skipped and
        logged. Reading and cleaning happen without the store lock (the server keeps answering);
        it is taken per upload, for the insert only. Returns how many uploads got fingerprints.

        Known trade-off: while this runs, a new upload that duplicates an old upload not yet
        fingerprinted passes the check, and both are stored. An old upload's times are not
        stored in clear, so closing that window would mean cleaning every old upload inside
        add_upload. It exists only on the first start after this upgrade, lasts as long as the
        backfill, and the owner's review still sees both days."""
        with self._lock:
            ids = [r[0] for r in self._db.execute(
                "select id from uploads where id not in (select upload from fingerprints where kind='tp')")]
        added, skipped = 0, []
        for upload_id in ids:
            try:
                with open(self._original_path(upload_id), "rb") as f:
                    original = gzip.decompress(f.read())
                fp = fingerprint(original, clean(original))
            except FileNotFoundError:  # deleted between the snapshot and the read: not a failure
                log.info("fingerprint backfill: upload %s is gone (deleted meanwhile)", upload_id)
                continue
            except Exception as e:
                skipped.append(upload_id)
                log.warning("fingerprint backfill: upload %s skipped (%s: %s)", upload_id, type(e).__name__, e)
                continue
            with self._lock:  # gone or fingerprinted meanwhile: nothing to add
                if (self._db.execute("select 1 from uploads where id=?", (upload_id,)).fetchone()
                        and not self._db.execute("select 1 from fingerprints where upload=? and kind='tp'",
                                                 (upload_id,)).fetchone()):
                    with self._db:
                        self._db.execute("delete from fingerprints where upload=?", (upload_id,))  # older kinds
                        self._db.executemany("insert into fingerprints(upload, kind, value) values(?,?,?)",
                                             self._fp_rows(upload_id, fp))
                    added += 1
        if skipped:
            log.warning("fingerprint backfill: skipped %d upload(s): %s", len(skipped), ", ".join(skipped))
        return added

    def backfill_dates(self):
        """The ski day's date for uploads stored before it was kept, from their originals. Reading happens without
        the store lock, one upload at a time; one that cannot be read keeps none. Returns how many got a date."""
        with self._lock:
            ids = [r[0] for r in self._db.execute("select id from uploads where date is null")]
        filled, skipped = 0, []
        for upload_id in ids:
            try:
                with open(self._original_path(upload_id), "rb") as f:
                    day = first_day(parse_gpx(gzip.decompress(f.read())))
            except FileNotFoundError:  # deleted meanwhile
                continue
            except Exception as e:
                skipped.append(upload_id)
                log.warning("date backfill: upload %s skipped (%s)", upload_id, type(e).__name__)
                continue
            with self._lock, self._db:
                filled += self._db.execute("update uploads set date=? where id=? and date is null",
                                           (day, upload_id)).rowcount
        if skipped:
            log.warning("date backfill: skipped %d upload(s)", len(skipped))
        return filled

    def strip_originals(self):
        """Files stored before only the route, heights and times were kept: rewrite them so (plain_gpx). A file that
        cannot be read, or would not read the same afterwards, stays as it is. Reading happens without the store lock,
        one upload at a time. Returns how many files were rewritten."""
        with self._lock:
            ids = [r[0] for r in self._db.execute("select id from uploads")]
        done, skipped = 0, []
        for upload_id in ids:
            path = self._original_path(upload_id)
            try:
                with gzip.open(path) as f:
                    original = f.read(len(PLAIN_HEAD))
                    if original == PLAIN_HEAD:
                        continue
                    original += f.read()
                segments = parse_gpx(original)
                plain = plain_gpx(segments)
                if parse_gpx(plain) != segments:
                    raise ValueError("reads differently")
                with self._lock:
                    if not self._db.execute("select 1 from uploads where id=?", (upload_id,)).fetchone():
                        continue  # deleted meanwhile
                    with open(path + ".tmp", "wb") as f:
                        f.write(gzip.compress(plain, mtime=0))
                    with self._db:  # before the file: after a crash in between, the next start does both again
                        self._db.execute("update fingerprints set value=? where upload=? and kind='file'",
                                         (self._fp_value("file", self._sha(plain)), upload_id))
                    os.replace(path + ".tmp", path)
                done += 1
            except FileNotFoundError:  # deleted meanwhile
                continue
            except Exception as e:
                skipped.append(upload_id)
                log.warning("strip: upload %s skipped (%s)", upload_id, type(e).__name__)
        if skipped:
            log.warning("strip: skipped %d upload(s)", len(skipped))
        return done

    def _note_deleted(self, uploads=(), account=None, keys=()):
        """Remember what people deleted in a file beside the database: a backup from before the deletion brings the
        rows back, and apply_deleted() then takes them out again."""
        lines = [f"upload {u}\n" for u in uploads] + ([f"account {account}\n"] if account else [])
        lines += [f"key {k}\n" for k in keys]
        if lines:
            with open(os.path.join(self.path, DELETED_FILE), "a", encoding="ascii") as f:
                f.writelines(lines)

    def apply_deleted(self):
        """After a restore: delete again what was deleted since that backup was made. -> how many"""
        try:
            with open(os.path.join(self.path, DELETED_FILE), encoding="ascii") as f:
                noted = [line.split() for line in f]
        except FileNotFoundError:
            return 0
        done = 0
        with self._lock:
            for kind, ident in (n for n in noted if len(n) == 2):
                table, column = {"upload": ("uploads", "id"), "account": ("accounts", "id"),
                                 "key": ("add_keys", "hash")}.get(kind, (None, None))
                if not table or not self._db.execute(f"select 1 from {table} where {column}=?", (ident,)).fetchone():
                    continue
                if kind == "account":
                    self.delete_account(ident)
                elif kind == "key":
                    with self._db:
                        self._db.execute("delete from add_keys where hash=?", (ident,))
                else:
                    with self._db:
                        self._drop_upload_rows(ident)
                        self._db.execute("delete from uploads where id=?", (ident,))
                    self._remove_original(ident)
                done += 1
        return done

    def _remove_original(self, upload_id):
        if not SAFE_ORIG.fullmatch(upload_id):  # never a path outside originals/
            return
        try:
            os.remove(self._original_path(upload_id))
        except FileNotFoundError:
            pass

    def _upload_limits_hit(self, account, ip_key):
        if self.role_of(account):  # editors and owners upload without limits
            return False
        return (self._count("upload_account", account) >= UPLOADS_PER_ACCOUNT
                or self._count("upload_ip", ip_key) >= UPLOADS_PER_IP)

    @locked
    def check_upload_allowed(self, account, ip):
        """Read-only: raise 429 upload_limit if today's attempts for the account or IP are used up."""
        if self._upload_limits_hit(account, self._hmac(b"ip:", ip)):
            raise StoreError(429, "upload_limit")

    @locked
    def count_upload_attempt(self, account, ip):
        """Count one upload attempt (successful or not) against both daily limits. Never refunded."""
        ip_key = self._hmac(b"ip:", ip)
        with self._db:
            self._purge_old_limits()
            self._bump("upload_account", account)
            self._bump("upload_ip", ip_key)

    @locked
    def limits_of(self, account, ip):
        """Today's counts beside the limits that refuse on them, for the person and for the address they are at, which counts
        everybody there. `max` is None where nothing stops them: staff have the upload limits with the iPhone shortcut only."""
        ip_key, staff = self._hmac(b"ip:", ip), self.role_of(account) is not None

        def row(what, kind, key, most):
            return {"what": what, "used": self._count(kind, key), "max": most}

        uploads = row("shortcut" if staff else "days", "upload_account", account, UPLOADS_PER_ACCOUNT)
        network = [row(uploads["what"], "upload_ip", ip_key, UPLOADS_PER_IP)]
        if not staff:
            network.append(row("names", "name_ip", ip_key, NAMES_PER_IP))
        return {"resets": (int(self._now()) // 86400 + 1) * 86400, "network": network, "account": [
            *([{**uploads, "what": "days", "max": None}] if staff else []), uploads,
            row("reports", "report", account, REPORTS_PER_ACCOUNT),
            row("names", "name_account", account, None if staff else NAMES_PER_ACCOUNT)]}

    def ski_date(self, value):
        """The date a person gave for their ski day, checked: 2000 to tomorrow in UTC (their today may be ahead)."""
        latest = datetime.fromtimestamp(self._now(), timezone.utc) + timedelta(days=1)
        try:
            if not SKI_DATE.fullmatch(value):
                raise ValueError
            datetime.strptime(value, "%Y-%m-%d")
            if not SKI_DATE_MIN <= value <= latest.strftime("%Y-%m-%d"):
                raise ValueError
        except ValueError:
            raise StoreError(400, "bad_date") from None
        return value

    @locked
    def add_upload(self, account, ip, original, result, counted=False, date=None):
        """Store a cleaned upload. With counted=True the caller already checked the limits and
        counted this attempt (check_upload_allowed, count_upload_attempt). `date` is the ski day (YYYY-MM-DD):
        the season follows it. Only the person who added the day is ever told it."""
        ip_key = self._hmac(b"ip:", ip)
        if not counted and self._upload_limits_hit(account, ip_key):
            raise StoreError(429, "upload_limit")
        if self._upload_count() >= self._max_uploads or self.free_bytes() < MIN_FREE_BYTES:
            raise StoreError(503, "full")
        fp = fingerprint(original, result)
        if self._is_duplicate(fp):  # same lock as the insert below: two copies cannot both pass
            raise StoreError(409, "duplicate")
        upload_id = secrets.token_urlsafe(16)
        final = self._original_path(upload_id)
        tmp = final + ".tmp"
        season = result["season"]
        if date:
            season = season_of(datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp())
        parts = result["parts"]
        pieces = [[list(p) for p in part["points"]] for part in parts]
        try:
            with open(tmp, "wb") as f:
                f.write(gzip.compress(original, mtime=0))
            os.replace(tmp, final)
            with self._db:
                self._purge_old_limits()
                self._db.execute("insert into uploads(id, account, added, season, date, cleaned) values(?,?,?,?,?,?)",
                                 (upload_id, account, self._today(), season, date,
                                  json.dumps(result["numbers"]) if "numbers" in result else None))
                for n, part in enumerate(parts):
                    points = [list(p) for p in part["points"]]
                    self._db.execute("insert into parts(id, upload, n, points) values(?,?,?,?)",
                                     (f"{upload_id}-{n}", upload_id, n, json.dumps(points, separators=(",", ":"))))
                self._insert_day_track(upload_id, self._today(), pieces)
                self._db.execute("insert into day_waiting(upload) values(?)", (upload_id,))
                self._db.executemany("insert into fingerprints(upload, kind, value) values(?,?,?)",
                                     self._fp_rows(upload_id, fp))
                if not counted:
                    self._bump("upload_account", account)
                    self._bump("upload_ip", ip_key)
        except BaseException:
            self._remove_original(upload_id)
            try:
                os.remove(tmp)
            except FileNotFoundError:
                pass
            raise
        return {"id": upload_id, "parts": len(parts), "season": season, "date": date}

    def uploads_of(self, account):
        """The person's own days. `status` is "tonight" until a published map holds the day (DayWatch looks), but at
        most until the day after it was added: a day no map can show does not wait for ever. `reported`: off the map
        because of a report, so only an owner or editor can put it back. The points are read once per day (outside the
        lock); after that the kept summary answers."""
        with self._lock:
            rows = self._db.execute(
                "select u.id, u.added, u.season, (select count(*) from parts p where p.upload=u.id), "
                "(select resort from tracks t where t.id='day-'||u.id), u.user_hidden, "
                "(select min(p.hidden) from parts p where p.upload=u.id), "
                "(select state from tracks t where t.id='day-'||u.id), u.date, u.summary, u.not_mine, "
                "exists(select 1 from day_waiting w where w.upload=u.id and w.on_map=0) "
                "from uploads u where u.account=? "
                "and (? or not exists(select 1 from tracks b where b.id='day-'||u.id and b.state='bin')) "
                "order by u.rowid", (account, 0 if self.role_of(account) else 1)).fetchall()
        yesterday = datetime.fromtimestamp(self._now() - 86400, timezone.utc).strftime("%Y-%m-%d")
        out = []
        for uid, added, season, count, resort, user_hidden, all_hidden, state, date, summary, not_mine, waits in rows:
            km, sketch = json.loads(summary) if summary else self._summarise(uid)
            status = ("hidden" if user_hidden or all_hidden or state not in (None, "map")
                      else "tonight" if waits and added >= yesterday else "map")
            out.append({"id": uid, "added": added, "date": date, "season": season, "parts": count, "resort": resort,
                        "km": km, "status": status, "sketch": sketch, "mine": not not_mine,
                        "reported": bool(all_hidden and state in (None, "map") and not user_hidden)})
        return out

    def _summarise(self, upload_id):
        """[km, sketch] of a day from its points, kept in `uploads.summary`."""
        read = "select points from parts where upload=? order by n"
        with self._lock:
            texts = self._db.execute(read, (upload_id,)).fetchall()
        pieces = [json.loads(t) for (t,) in texts]
        found = [round(sum(track_km([piece]) for piece in pieces), 1), self._sketch(pieces)]
        with self._lock:
            if self._db.execute(read, (upload_id,)).fetchall() == texts:  # not re-cleaned meanwhile
                with self._db:
                    self._db.execute("update uploads set summary=? where id=?",
                                     (json.dumps(found, separators=(",", ":")), upload_id))
        return found

    SKETCH_POINTS = 48

    @classmethod
    def _sketch(cls, pieces):
        """A day's parts joined and thinned (uniform stride) to at most SKETCH_POINTS [lon, lat] pairs."""
        flat = [[round(p[1], 5), round(p[0], 5)] for piece in pieces for p in piece]
        step = -(-len(flat) // cls.SKETCH_POINTS) or 1
        thin = flat[::step]
        if flat and thin[-1] != flat[-1] and len(thin) < cls.SKETCH_POINTS:
            thin.append(flat[-1])
        return thin

    @locked
    def set_user_hidden(self, upload_id, account, hidden):
        """A person hides their own day from the public map, or shows it again. Only `uploads.user_hidden`
        changes: a part an editor hid stays hidden whatever this says."""
        row = self._db.execute("select account from uploads where id=?", (upload_id,)).fetchone()
        if not row:
            raise StoreError(404, "not_found")
        if row[0] != account:
            raise StoreError(403, "forbidden")
        with self._db:
            self._db.execute("update uploads set user_hidden=? where id=?", (1 if hidden else 0, upload_id))

    @locked
    def upload_track(self, upload_id, account):
        """The cleaned parts of one upload, for its own account or a site owner. A part id
        ("<upload>-<n>", as reports name it) finds its upload too."""
        row = self._db.execute("select id, account, added, season from uploads where id=?", (upload_id,)).fetchone()
        if not row:
            part = self._db.execute("select upload from parts where id=?", (upload_id,)).fetchone()
            if part:
                row = self._db.execute("select id, account, added, season from uploads where id=?", (part[0],)).fetchone()
        if not row:
            raise StoreError(404, "not_found")
        if row[1] != account and account not in self._owners:
            raise StoreError(403, "forbidden")
        parts = self._db.execute("select points from parts where upload=? order by n", (row[0],)).fetchall()
        return {"id": row[0], "added": row[2], "season": row[3],
                "parts": [{"points": json.loads(p[0])} for p in parts]}

    def _own_stops(self, upload_id, account):
        """(the estimate as find_stops kept it or None, the corrections) of the person's own day. Nobody else's: a site
        owner does not see them either."""
        row = self._db.execute("select account, stops, stop_fixes from uploads where id=?", (upload_id,)).fetchone()
        if not row:
            raise StoreError(404, "not_found")
        if row[0] != account:
            raise StoreError(403, "forbidden")
        kept = json.loads(row[1]) if row[1] else {}
        return kept["stops"] if kept.get("v") == STOPS_VERSION else None, json.loads(row[2] or "[]")

    @locked
    def kept_stops(self, upload_id, account):
        """The stops of the person's own day, as they corrected them; None when they are not worked out yet."""
        stops, fixes = self._own_stops(upload_id, account)
        return None if stops is None else corrected(stops, fixes)

    def find_stops(self, upload_id):
        """Work out a day's stops from its whole recording (day/stops.py) and keep them. The file is read without the
        store lock. False when the file is gone."""
        try:
            with gzip.open(self._original_path(upload_id)) as f:
                found = stops_of(f.read())
        except FileNotFoundError:
            return False
        text = json.dumps({"v": STOPS_VERSION, "stops": found}, ensure_ascii=False, separators=(",", ":"))
        with self._lock, self._db:
            self._db.execute("update uploads set stops=? where id=?", (text, upload_id))
        return True

    @locked
    def correct_stop(self, upload_id, account, at, kind):
        """The person says what the stop that starts at `at` was; None, or what the estimate says: no correction. Returns
        the day's stops."""
        stops, fixes = self._own_stops(upload_id, account)
        stop = next((s for s in stops or () if s["at"] == at), None)
        if stop is None:
            raise StoreError(404, "not_found")
        fixes = [f for f in fixes if not overlap(stop, f)]
        if kind not in (None, stop["kind"]):
            fixes.append([at, at + stop["s"], kind])
        with self._db:
            self._db.execute("update uploads set stop_fixes=? where id=?",
                             (json.dumps(fixes, separators=(",", ":")) if fixes else None, upload_id))
        return corrected(stops, fixes)

    @locked
    def delete_upload(self, upload_id, account):
        row = self._db.execute("select account from uploads where id=?", (upload_id,)).fetchone()
        if not row:
            raise StoreError(404, "not_found")
        if self.role_of(account):  # an owner or editor never deletes for real: the ski day goes to the bin
            self.track_action(account, "day-" + upload_id, "bin", {})
            if row[0] == account:  # their own: deleted, as far as they are concerned
                with self._db:
                    self._db.execute("delete from day_waiting where upload=?", (upload_id,))
            return
        if row[0] != account:
            raise StoreError(403, "forbidden")
        with self._db:
            self._drop_upload_rows(upload_id)
            self._db.execute("delete from uploads where id=?", (upload_id,))
        self._remove_original(upload_id)
        self._note_deleted(uploads=[upload_id])

    # reports
    @locked
    def report(self, account, kind, target, reason, ip=""):
        """Store a report. True when what it is about left the map with it (or was off it, or has no such rule);
        False when a visitor's track waits for an owner or editor, because today's automatic hides are used up."""
        if kind not in REASONS:
            raise StoreError(400, "bad_kind")
        if reason not in REASONS[kind]:
            raise StoreError(400, "bad_reason")
        if not isinstance(target, str) or not 0 < len(target) <= SEGMENT_TARGET_MAX:
            raise StoreError(400, "bad_target")
        if kind == "segment" and not SEGMENT_TARGET.fullmatch(target):
            raise StoreError(400, "bad_target")
        if kind == "descent":
            row = self._db.execute("select official from parts where id=?", (target,)).fetchone()
            if not row or row[0]:
                raise StoreError(409, "not_reportable")
        hide_upload = None
        if kind == "track":
            if not TRACK_TARGET.fullmatch(target) or target.lower().endswith(".gpx") or target != target.strip():
                raise StoreError(400, "bad_target")
            if target.startswith("day-"):
                upload = target[4:]
                if not self._db.execute("select 1 from uploads where id=?", (upload,)).fetchone():
                    raise StoreError(404, "not_found")
                official = self._db.execute("select max(official) from parts where upload=?", (upload,)).fetchone()[0]
                hide_upload = None if official else upload  # an owner-checked track waits for the owner
        if self._db.execute("select 1 from reports where account=? and kind=? and target=?",
                            (account, kind, target)).fetchone():
            raise StoreError(409, "already_reported")
        if self._count("report", account) >= REPORTS_PER_ACCOUNT:
            raise StoreError(429, "report_limit")
        with self._db:
            self._purge_old_limits()
            self._db.execute("insert into reports(account, kind, target, reason) values(?,?,?,?)",
                             (account, kind, target, reason))
            self._bump("report", account)
            where, what = ("id=?", target) if kind == "descent" else ("upload=?", hide_upload)
            if what is None or not self._db.execute(f"select 1 from parts where {where} and hidden=0", (what,)).fetchone():
                return True
            limits = (("hide_account", account, HIDES_PER_ACCOUNT), ("hide_ip", self._hmac(b"ip:", ip), HIDES_PER_IP),
                      ("hide_all", "", HIDES_PER_DAY))
            if any(self._count(k, key) >= most for k, key, most in limits):
                return False
            for k, key, _ in limits:
                self._bump(k, key)
            self._db.execute(f"update parts set hidden=1 where {where}", (what,))
            return True

    # reading
    @locked
    def hidden_files(self):
        """The public list the app filters descents by, by the name the build knows them. The live build
        may be older than a deletion or a hide (also after "Back to the previous map"), so it holds
        everything that is off the map now. Unsorted archive tracks were never public: not listed."""
        day = [r[0] for r in self._db.execute(OFF_MAP_PARTS + " order by 1")]
        archive = [r[0] for r in self._db.execute("select name from hidden_tracks order by rowid")]
        binned = [r[0] for r in self._db.execute(
            "select id from tracks where source='archive' and state='bin' order by rowid")]
        return day + archive + [name for name in binned if name not in archive]

    def hidden_keys(self):
        """hidden_files, as short hashes: the app finds the tracks it holds in it, and nobody can read a list of the
        recordings that people took off the map."""
        return [_ref(name) for name in self.hidden_files()]

    def _upload_count(self):
        return self._db.execute("select count(*) from uploads").fetchone()[0]

    @locked
    def upload_room(self):
        """How many days are kept, hidden and binned ones too, and the most that are (DAY_MAX_UPLOADS)."""
        return {"count": self._upload_count(), "max": self._max_uploads}

    @locked
    def admin_view(self):
        """`recent`: the newest uploads that are not in the bin. `disk_low`: uploads are refused for want of space."""
        recent = [{"id": r[0], "added": r[1], "season": r[2], "parts": r[3], "resort": r[4],
                   "hidden": bool(r[5] or r[6]), "official": bool(r[7])} for r in self._db.execute(
            "select u.id, u.added, u.season, (select count(*) from parts p where p.upload=u.id), t.resort, u.user_hidden, "
            "(select min(p.hidden) from parts p where p.upload=u.id), "
            "t.official "
            "from uploads u left join tracks t on t.id='day-'||u.id where coalesce(t.state,'map')!='bin' "
            "order by u.rowid desc limit 50")]
        return {"reported": self._report_items(), "recent": recent, "disk_low": self.free_bytes() < MIN_FREE_BYTES,
                **self.names_view()}

    def _report_items(self):
        reported = []
        rows = self._db.execute(
            "select kind, target, reason, count(*) from reports where resolved=0 "
            "group by kind, target, reason "
            "order by min(rowid)").fetchall()
        index = {}
        for kind, target, reason, n in rows:
            item = index.get((kind, target))
            if item is None:
                item = index[(kind, target)] = {"kind": kind, "target": target, "reasons": {},
                                                "hidden": False, "official": False,
                                                "person": self._person_of(kind, target)}
                if kind == "descent":
                    row = self._db.execute(
                        "select p.hidden, t.official from parts p left join tracks t on t.id='day-'||p.upload "
                        "where p.id=?", (target,)).fetchone()
                    if row:
                        item["hidden"], item["official"] = bool(row[0]), bool(row[1])
                if kind == "track":
                    item.update(self._track_state(target))
                reported.append(item)
            item["reasons"][reason] = n
        return reported

    @locked
    def admin_action(self, item_id, action, by=None):
        if action not in ("restore", "accept", "official"):
            raise StoreError(400, "bad_action")
        part = self._db.execute("select upload from parts where id=?", (item_id,)).fetchone()
        upload = self._db.execute("select 1 from uploads where id=?", (item_id,)).fetchone()
        segment = self._db.execute("select 1 from reports where kind='segment' and target=?",
                                   (item_id,)).fetchone()
        if not (part or upload or segment):
            raise StoreError(404, "not_found")

        def apply():
            if part or upload:
                where = "id=?" if part else "upload=?"
                if action in ("accept", "official"):
                    self._db.execute(f"update parts set official=1, hidden=0 where {where}", (item_id,))
                    if action == "official":
                        self._mark_official("day-" + (part[0] if part else item_id))
                else:
                    self._db.execute(f"update parts set hidden=0 where {where}", (item_id,))
                # keep the rows (one report per account and target still holds), just resolve them
                if part:
                    self._db.execute("update reports set resolved=1 where kind='descent' and target=?",
                                     (item_id,))
                else:
                    self._db.execute("update reports set resolved=1 where kind='descent' and target in "
                                     "(select id from parts where upload=?)", (item_id,))
            if segment:
                self._db.execute("update reports set resolved=1 where kind='segment' and target=?",
                                 (item_id,))
        if by is None:
            with self._db:
                apply()
        elif part or upload:
            self._act(by, "report_" + action, "track", "day-" + (part[0] if part else item_id),
                      ("parts", "open") if action == "restore" else ("parts", "official", "open"), apply)
        else:
            self._act(by, "report_" + action, "segment", item_id, ("open",), apply)

    def _mark_official(self, track_id):
        self._db.execute("update tracks set official=1 where id=?", (track_id,))

    def _track_state(self, target):
        marked = self._db.execute("select official from tracks where id=?", (target,)).fetchone()
        official = bool(marked and marked[0])
        if target.startswith("day-"):
            row = self._db.execute("select min(hidden) from parts where upload=?",
                                   (target[4:],)).fetchone()
            return {"archive": False, "hidden": bool(row[0]), "official": official}
        hidden = self._db.execute("select 1 from hidden_tracks where name=?", (target,)).fetchone()
        return {"archive": True, "hidden": bool(hidden), "official": official}

    @locked
    def admin_track(self, target, action, by=None):
        """A decision on a reported track: hide it, restore it, approve a visitor's track (reports
        then only queue), approve it and mark it official, or dismiss the reports. Every one resolves them.
        With `by` (an account) the change is logged and can be undone."""
        if action not in TRACK_ACTIONS:
            raise StoreError(400, "bad_action")
        if not isinstance(target, str) or not self._db.execute(
                "select 1 from reports where kind='track' and target=?", (target,)).fetchone():
            raise StoreError(404, "not_found")
        visitor = target.startswith("day-")

        def apply():
            if visitor and action != "dismiss":
                hidden = 1 if action == "hide" else 0
                extra = ", official=1" if action in ("accept", "official") else ""
                self._db.execute(f"update parts set hidden=?{extra} where upload=?", (hidden, target[4:]))
                if action == "official":
                    self._mark_official(target)
            elif not visitor and action == "hide":
                self._db.execute("insert or ignore into hidden_tracks(name) values(?)", (target,))
            elif not visitor and action == "restore":
                self._db.execute("delete from hidden_tracks where name=?", (target,))
            self._db.execute("update reports set resolved=1 where kind='track' and target=?", (target,))
        if by is None:
            with self._db:
                apply()
        else:
            self._act(by, "report_" + action, "track", target,
                      ("hidden", "open") if not visitor else
                      ("parts", "official", "open") if action in ("accept", "official") else ("parts", "open"), apply)

    @locked
    def is_owner(self, account):
        return account in self._owners

    @locked
    def role_of(self, account):
        """'owner', 'editor' or None (an id in both lists is an owner)."""
        if account in self._owners:
            return "owner"
        return "editor" if account in self._editors else None

    # web push subscriptions (owners only; the caller checks that)
    MAX_PUSH_PER_OWNER = 5

    @locked
    def add_push(self, account, endpoint):
        with self._db:
            # insert or replace gives the row a new rowid: rowid order is subscription order
            if self._push_added:
                self._db.execute("insert or replace into push_subs(account, endpoint, added) values(?,?,0)",
                                 (account, endpoint))
            else:
                self._db.execute("insert or replace into push_subs(account, endpoint) values(?,?)",
                                 (account, endpoint))
            self._db.execute(
                "delete from push_subs where account=? and endpoint not in ("
                "select endpoint from push_subs where account=? order by rowid desc limit ?)",
                (account, account, self.MAX_PUSH_PER_OWNER))
            self._drop_orphan_notes()

    @locked
    def remove_push(self, account, endpoint):
        with self._db:
            self._db.execute("delete from push_subs where account=? and endpoint=?", (account, endpoint))
            self._drop_orphan_notes()

    @locked
    def push_endpoints(self):
        """Endpoints of current owners only (a former owner's device gets nothing)."""
        return [r[1] for r in self._db.execute("select account, endpoint from push_subs order by rowid")
                if r[0] in self._owners]

    @locked
    def drop_push(self, endpoint):
        """The push service says the address is gone: forget it for every use."""
        with self._db:
            self._db.execute("delete from push_subs where endpoint=?", (endpoint,))
            self._db.execute("delete from day_push where endpoint=?", (endpoint,))
            self._drop_orphan_notes()

    @locked
    def push_uses(self, account, endpoint):
        """What this account has this address turned on for: "owner", "day"."""
        uses = []
        for use, table in (("owner", "push_subs"), ("day", "day_push")):
            if (use != "owner" or account in self._owners) and self._db.execute(
                    "select 1 from %s where account=? and endpoint=?" % table, (account, endpoint)).fetchone():
                uses.append(use)
        return uses

    # "your day is on the map": any account's devices, and its uploads not yet seen on the map
    MAX_DAY_PUSH_PER_ACCOUNT = 5

    def _trim_day_push(self, account):
        self._db.execute(
            "delete from day_push where account=? and endpoint not in ("
            "select endpoint from day_push where account=? order by rowid desc limit ?)",
            (account, account, self.MAX_DAY_PUSH_PER_ACCOUNT))
        self._drop_orphan_notes()

    @locked
    def add_day_push(self, account, endpoint):
        with self._db:
            self._db.execute("insert or replace into day_push(account, endpoint) values(?,?)", (account, endpoint))
            self._trim_day_push(account)

    @locked
    def remove_day_push(self, account, endpoint):
        with self._db:
            self._db.execute("delete from day_push where account=? and endpoint=?", (account, endpoint))
            self._drop_orphan_notes()

    @locked
    def waiting_uploads(self):
        return [r[0] for r in self._db.execute("select upload from day_waiting order by rowid")]

    @locked
    def set_on_map(self, upload_ids):
        """The published map holds these of the waiting uploads, and none of the others."""
        with self._db:
            self._db.execute("update day_waiting set on_map=0 where on_map=1")
            self._db.executemany("update day_waiting set on_map=1 where upload=?", [(i,) for i in upload_ids])

    @locked
    def untold_uploads(self):
        """The waiting uploads the published map holds: their people were not told yet."""
        return [r[0] for r in self._db.execute("select upload from day_waiting where on_map=1 order by rowid")]

    @locked
    def day_landed(self, upload_ids):
        """These uploads are in the published map. Takes them off the waiting list, notes one thing for each
        device of each account concerned and returns those endpoints. A day taken off the map since that
        build (hidden or binned) keeps waiting."""
        endpoints = []
        with self._db:
            landed = {}
            for upload_id in upload_ids:
                row = self._db.execute(
                    "select u.account from day_waiting w join uploads u on u.id=w.upload "
                    "left join tracks t on t.id='day-'||u.id where u.id=? and u.user_hidden=0 "
                    "and coalesce(t.state,'map')='map' "
                    "and exists(select 1 from parts p where p.upload=u.id and p.hidden=0)", (upload_id,)).fetchone()
                if row:
                    landed.setdefault(row[0], []).append(upload_id)
            for account, ids in landed.items():
                self._db.executemany("delete from day_waiting where upload=?", [(i,) for i in ids])
                kind = "day:" + ids[0] if len(ids) == 1 else "days"
                for (endpoint,) in self._db.execute(
                        "select endpoint from day_push where account=? order by rowid", (account,)).fetchall():
                    self._note(endpoint, kind)
                    endpoints.append(endpoint)
        return endpoints

    # A push carries no text: the device asks what it was about (push_notes).
    MAX_NOTES_PER_DEVICE = 10
    NOTE_TTL_S = 86400

    def _drop_orphan_notes(self):
        self._db.execute("delete from push_notes where endpoint not in "
                         "(select endpoint from push_subs union select endpoint from day_push)")

    def _drop_old_notes(self):
        self._db.execute("delete from push_notes where at < ?", (self._now() - self.NOTE_TTL_S,))

    @locked
    def queue_push(self, kind):
        """Note `kind` for every owner device; returns their endpoints."""
        endpoints = self.push_endpoints()
        with self._db:
            for endpoint in endpoints:
                self._note(endpoint, kind)
        return endpoints

    def _note(self, endpoint, kind):
        """Call in a transaction: `kind` waits for this device, the oldest beyond the cap go."""
        self._db.execute("insert into push_notes(endpoint, kind, at) values(?,?,?)", (endpoint, kind, self._now()))
        self._db.execute(
            "delete from push_notes where endpoint=? and rowid not in ("
            "select rowid from push_notes where endpoint=? order by rowid desc limit ?)",
            (endpoint, endpoint, self.MAX_NOTES_PER_DEVICE))

    @locked
    def take_push(self, endpoint):
        """The kinds waiting for this device, oldest first; they are removed."""
        with self._db:
            self._drop_old_notes()
            kinds = [r[0] for r in self._db.execute(
                "select kind from push_notes where endpoint=? order by rowid", (endpoint,))]
            self._db.execute("delete from push_notes where endpoint=?", (endpoint,))
        return kinds

    @locked
    def priority(self):
        """The owner's ordered list of ski area ids (what the build shades first)."""
        return [r[0] for r in self._db.execute("select area from priority order by pos")]

    @locked
    def set_priority(self, ids):
        """Replace the whole list, all or nothing."""
        if not isinstance(ids, list) or len(ids) > PRIORITY_MAX:
            raise StoreError(400, "bad_priority")
        for i in ids:
            if not isinstance(i, str) or not AREA_ID.fullmatch(i):
                raise StoreError(400, "bad_priority")
        if len(set(ids)) != len(ids):
            raise StoreError(400, "bad_priority")
        with self._db:
            self._db.execute("delete from priority")
            self._db.executemany("insert into priority(area) values(?)", [(i,) for i in ids])

    EXPORT_BATCH = 25

    def export_stream(self):
        """The export as bytes chunks of `{"priority":[...],"parts":[...],"archive":[...],"decisions":[...],
        "imported":bool,"missing":[ids],"off_map":int,"removed":[ids],"names":[...]}`, built from the stored JSON text
        without parsing it, a batch of rows at a time (memory stays flat as uploads grow). The lock is
        taken per batch only."""
        yield b'{"priority":' + json.dumps(self.priority()).encode("utf-8") + b',"parts":['
        last, first = -1, True
        while True:
            with self._lock:
                rows = self._db.execute(
                    "select p.rowid, p.id, u.season, p.official, p.points from parts p "
                    "join uploads u on u.id=p.upload left join tracks t on t.id='day-'||u.id "
                    "where p.hidden=0 and u.user_hidden=0 and coalesce(t.state,'map')='map' and t.edits is null and p.rowid>? "
                    "order by p.rowid limit ?", (last, self.EXPORT_BATCH)).fetchall()
            if not rows:
                break
            out = []
            for rowid, pid, season, official, points in rows:
                out.append('%s{"id":%s,"season":%s,"official":%s,"points":%s}' % (
                    "" if first else ",", json.dumps("day-" + pid), json.dumps(season),
                    "true" if official else "false", points))
                first = False
                last = rowid
            yield "".join(out).encode("utf-8")
        # edited days last: their stored parts are replayed through the instructions. Still one entry
        # (one file) per part; a cut makes extra pieces, which travel as "pieces" and become trksegs.
        after = ""
        edited_out = []
        while True:
            with self._lock:
                rows = self._db.execute(
                    "select t.id, t.orig, t.edits, u.season from tracks t join uploads u on u.id=t.orig "
                    "where t.source='day' and t.state='map' and t.edits is not null and u.user_hidden=0 and t.id>? "
                    "order by t.id limit ?", (after, self.EXPORT_BATCH)).fetchall()
                batch = []
                for tid, orig, edits, season in rows:
                    flags = dict(self._db.execute("select n, official from parts where upload=?", (orig,)))
                    ids = dict(self._db.execute("select n, id from parts where upload=?", (orig,)))
                    for n, hidden, pieces in self.edited_parts(orig, json.loads(edits)):
                        if not hidden:
                            batch.append((ids[n], season, flags[n], pieces))
                            del ids[n]
                    edited_out.extend("day-" + i for i in ids.values())  # hidden, or trimmed away whole
            if not rows:
                break
            after = rows[-1][0]
            out = []
            for pid, season, official, pieces in batch:
                entry = {"id": "day-" + pid, "season": season, "official": bool(official), "points": pieces[0]}
                if len(pieces) > 1:
                    entry["pieces"] = pieces
                out.append("%s%s" % ("" if first else ",", json.dumps(entry, separators=(",", ":"))))
                first = False
            yield "".join(out).encode("utf-8")
        yield b'],"archive":['
        missing = []
        yield from self._export_archive(missing)
        yield b'],"decisions":' + json.dumps(self._export_decisions(), separators=(",", ":")).encode("utf-8")
        with self._lock:
            row = self._db.execute("select value from meta where key='archive_imported'").fetchone()
            off_map = self._db.execute(
                "select count(*) from tracks t where t.source='archive' and (t.state!='map' "
                "or exists(select 1 from hidden_tracks h where h.name=t.id))").fetchone()[0]
        yield b',"imported":' + (b"true" if row and row[0] == "1" else b"false")
        yield b',"missing":' + json.dumps(missing).encode("utf-8") + b',"off_map":%d' % off_map
        removed = self._export_removed(edited_out)
        yield b',"removed":' + json.dumps(removed, separators=(",", ":")).encode("utf-8")
        yield b',"names":' + json.dumps(self._export_names(), separators=(",", ":")).encode("utf-8") + b"}"

    @locked
    def _export_removed(self, edited_out):
        """The tracks that are off the map on purpose, by the name the build knows them: archive tracks
        binned, unsorted or hidden, and `day-<part id>` for parts hidden, binned or hidden by their owner
        (`edited_out`: the parts of edited days that are not exported), and the parts deleted for good in
        the last 60 days. The build does not count their leaving as a loss."""
        rows = self._db.execute(
            OFF_MAP_PARTS + " union select id from tracks where source='archive' and state!='map' "
            "union select name from hidden_tracks").fetchall()
        return sorted({r[0] for r in rows} | set(edited_out))

    def _export_decisions(self):
        """Active slope section decisions as the build reads them."""
        return [{k: d[k] for k in ("id", "shape", "accept", "hide", "run", "signed", "grade")}
                for d in self.decisions_list()]

    def _export_archive(self, missing):
        """Archive tracks on the map and not hidden: `{"name": id, "gpx_gz": base64}`. An unedited one is
        its stored gzip as it is; an edited one is the pieces left by its edits, one <trkseg> each. Rows are
        read per batch under the lock, files outside it. The ids of the tracks whose original cannot be read
        (they drop off the map) are added to `missing`."""
        after, first = None, True
        while True:
            with self._lock:
                rows = self._db.execute(
                    "select t.id, t.orig, t.edits from tracks t where t.source='archive' and t.state='map' "
                    "and not exists(select 1 from hidden_tracks h where h.name=t.id) "
                    "and (? is null or t.id>?) order by t.id limit ?", (after, after, self.EXPORT_BATCH)).fetchall()
            if not rows:
                return
            after = rows[-1][0]
            out = []
            for tid, orig, edits in rows:
                try:
                    gz = self._archive_gz(orig, json.loads(edits) if edits else None)
                except (OSError, EOFError, zlib.error, GpxError) as e:
                    log.warning("export: archive track %r skipped (%s)", tid, type(e).__name__)
                    missing.append(tid)
                    continue
                out.append("%s%s" % ("" if first else ",", json.dumps(
                    {"name": tid, "gpx_gz": base64.b64encode(gz).decode("ascii")}, separators=(",", ":"))))
                first = False
            if out:
                yield "".join(out).encode("utf-8")

    def export_all(self):
        """The whole export, parsed (the server streams `export_stream` instead)."""
        return json.loads(b"".join(self.export_stream()))

    def export(self):
        """The parts as a list (parsed)."""
        return self.export_all()["parts"]


    @locked
    def sweep(self):
        """Drop expired challenges, sessions, keys for adding days, push notes and deleted parts' ids and yesterday's
        limit counters; the binned days of accounts that no longer exist, old re-clean backups, and originals a crash left behind."""
        left = [r[0] for r in self._db.execute(
            "select u.id from uploads u join tracks t on t.id='day-'||u.id where t.state='bin' "
            "and coalesce(t.changed, 0) < ? and u.account not in (select id from accounts)",
            (self._now() - LEFT_BIN_TTL_S,))]
        with self._db:
            for uid in left:
                self._drop_upload_rows(uid)
                self._db.execute("delete from uploads where id=?", (uid,))
            if self._has_backups():
                self._db.execute(
                    "delete from reclean_backup where upload not in (select id from uploads) or run in "
                    "(select cast(target as integer) from log where action='reclean' and at < ?)",
                    (self._now() - BACKUP_TTL_S,))
            self._drop_old_notes()
            self._db.execute("delete from gone_parts where at < ?", (self._now() - GONE_TTL_S,))
            self._db.execute("delete from challenges where expires <= ?", (self._now(),))
            self._db.execute("delete from sessions where expires <= ?", (self._now(),))
            self._db.execute("delete from add_keys where used <= ?", (self._now() - ADD_KEY_TTL_S,))
            self._forget_snow_phones()
            self._purge_old_limits()
        for uid in left:
            self._remove_original(uid)
        self._note_deleted(uploads=left)
        self._sweep_originals()

    def _sweep_originals(self):
        """Remove half-written originals and those no row names, once they are an hour old. Lock held."""
        old = []
        for entry in os.scandir(self._originals):
            if entry.is_file() and self._clock() - entry.stat().st_mtime > ORPHAN_AGE_S:
                old.append(entry.name)
        for name in [n for n in old if n.endswith(".tmp")]:
            os.remove(os.path.join(self._originals, name))
        known = {r[0] for r in self._db.execute("select id from uploads union select orig from tracks")}
        orphans = [n for n in old if n.endswith(".gpx.gz") and n[:-len(".gpx.gz")] not in known]
        if len(orphans) > ORPHANS_MAX:
            log.warning("sweep: %d originals have no row, none removed: is this the right database?", len(orphans))
            return
        for name in orphans:
            os.remove(os.path.join(self._originals, name))

import functools
import os
import socketserver

import pytest

from tools import status_names, towns

# A test server looks this often whether it should stop. Python's own half a second is waited for in every test that has one.
socketserver.BaseServer.serve_forever.__defaults__ = (0.02,)
# The lists of towns and of ski area names are in the repository, and every test that builds a map asks for them: read
# once. Here, before tools.build_tiles takes the functions over.
towns.load_towns = functools.lru_cache(maxsize=None)(towns.load_towns)
status_names.load_names = functools.lru_cache(maxsize=None)(status_names.load_names)


@pytest.fixture(autouse=True)
def no_pause(monkeypatch):
    """Downloads that fail are tried again after a pause; the tests need not wait for it."""
    for name in ('tools.osm_files', 'tools.fetch_day'):
        monkeypatch.setattr(f'{name}.PAUSE_S', 0)


def pytest_terminal_summary(terminalreporter):
    skipped = terminalreporter.stats.get('skipped', [])
    if skipped and os.environ.get('NO_SKIPPED_TESTS'):
        terminalreporter.write_line(f'{len(skipped)} tests were skipped, and this run must run them all (see -rs)', red=True)


def pytest_sessionfinish(session, exitstatus):
    """The map build has every tool the tests need (tippecanoe, rsync, the renderer): a skipped test there is an error."""
    reporter = session.config.pluginmanager.get_plugin('terminalreporter')
    if os.environ.get('NO_SKIPPED_TESTS') and reporter and reporter.stats.get('skipped') and exitstatus == 0:
        session.exitstatus = pytest.ExitCode.TESTS_FAILED

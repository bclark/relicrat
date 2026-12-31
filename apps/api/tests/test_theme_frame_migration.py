"""Migration 0024 allows a stored frame color, rewrites no theme, and can be rolled back."""
import json
import os
import runpy
import threading

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from relicrat.theme_values import DEFAULT_THEME, PRESETS, STORED_DEFAULT, THEME_CHECK, Theme

URL = os.getenv('TEST_DATABASE_URL')
pytestmark = pytest.mark.skipif(not URL, reason='TEST_DATABASE_URL not configured')
OLD, NEW = '0023_note_history', '0024_theme_frame'
MIGRATION = runpy.run_path('alembic/versions/0024_theme_frame.py')


def without_frame(theme):
    return {**theme, 'colors': {key: value for key, value in theme['colors'].items() if key != 'frame'}}


CUSTOM = {**without_frame(PRESETS[2]), 'name': 'Night shelf', 'font': 'serif', 'density': 'compact'}


@pytest.fixture
def database():
    engine, config = create_engine(URL), Config('alembic.ini')

    def store(theme, revision):
        with engine.begin() as db:
            db.execute(text('UPDATE appearance_settings SET theme=CAST(:theme AS jsonb),revision=:revision WHERE id=1'),
                       {'theme': json.dumps(theme), 'revision': revision})

    def row():
        # xmin shows whether the row itself was written again.
        with engine.connect() as db:
            return tuple(db.execute(text('SELECT theme::text,revision,xmin::text FROM appearance_settings WHERE id=1')).one())
    try:
        yield engine, config, store, row
    finally:
        command.upgrade(config, 'head')
        store(DEFAULT_THEME, 0)
        engine.dispose()


def test_only_the_theme_rule_changes(database):
    engine, config, _, _ = database
    assert MIGRATION['OLD_CHECK'] == runpy.run_path('alembic/versions/0008_appearance.py')['THEME_CHECK']
    assert MIGRATION['NEW_CHECK'] == THEME_CHECK
    def table():
        with engine.connect() as db:
            rules = dict(db.execute(text("SELECT conname,pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='appearance_settings'::regclass")).all())
            return rules.pop('appearance_theme'), rules, db.scalar(text("SELECT column_default FROM information_schema.columns WHERE table_name='appearance_settings' AND column_name='theme'"))
    command.downgrade(config, OLD); before = table()
    command.upgrade(config, NEW); after = table()
    assert before[1:] == after[1:] and before[0] != after[0]
    command.downgrade(config, OLD)
    assert table() == before


@pytest.mark.parametrize('theme', [*map(without_frame, PRESETS), CUSTOM], ids=lambda theme: theme['name'])
@pytest.mark.parametrize('revision', [0, 7])
def test_upgrade_leaves_every_stored_theme_alone(database, theme, revision):
    _, config, store, row = database
    command.downgrade(config, OLD)
    store(theme, revision)
    before = row()
    command.upgrade(config, NEW)
    assert row() == before and Theme.model_validate(json.loads(before[0])).colors.frame
    # A row that never had a frame also comes back untouched.
    command.downgrade(config, OLD)
    assert row() == before


def test_fresh_install_and_the_older_rule(database):
    engine, config, store, row = database
    command.downgrade(config, '0007_comics')
    command.upgrade(config, 'head')
    theme, revision, _ = row()
    assert (json.loads(theme), revision) == (STORED_DEFAULT, 1)
    assert Theme.model_validate(json.loads(theme)).model_dump() == DEFAULT_THEME
    with engine.begin() as db:
        db.execute(text('DELETE FROM appearance_settings')); db.execute(text('INSERT INTO appearance_settings (id) VALUES (1)'))
    assert json.loads(row()[0]) == STORED_DEFAULT
    store(DEFAULT_THEME, 2)
    command.downgrade(config, OLD)
    # What a newer API meets on a database without this migration: reading works, saving a frame does not.
    before = row()
    with pytest.raises(IntegrityError, match='appearance_theme'): store(DEFAULT_THEME, 3)
    assert row() == before


@pytest.mark.parametrize('stored,kept,revision,legacy', [
    (DEFAULT_THEME, STORED_DEFAULT, 6, True),
    ({**DEFAULT_THEME, 'colors': {**DEFAULT_THEME['colors'], 'frame': '#334455'}}, STORED_DEFAULT, 6, True),
    ({**CUSTOM, 'colors': {**CUSTOM['colors'], 'frame': '#334455'}}, CUSTOM, 6, False),
    (STORED_DEFAULT, STORED_DEFAULT, 5, True),
    (CUSTOM, CUSTOM, 5, False),
], ids=['factory', 'factory with another frame', 'custom', 'untouched factory', 'untouched custom'])
def test_downgrade_through_the_factory_migration(database, stored, kept, revision, legacy):
    _, config, store, row = database
    store(stored, 5)
    command.downgrade(config, OLD)
    assert (json.loads(row()[0]), row()[1]) == (kept, revision)
    command.downgrade(config, '0009_csv_import')
    old = json.loads(runpy.run_path('alembic/versions/0010_brand_default.py')['OLD_DEFAULT'])
    assert (json.loads(row()[0]), row()[1]) == ((old, revision + 1) if legacy else (kept, revision))
    command.upgrade(config, 'head')
    # A higher revision is never mistaken for an untouched installation.
    assert (json.loads(row()[0]), row()[1]) == ((old, revision + 1) if legacy else (kept, revision))


@pytest.mark.parametrize('step', ['upgrade', 'downgrade'])
def test_a_save_in_progress_is_waited_for(database, step):
    engine, config, store, row = database
    change, start, target = (command.upgrade, OLD, NEW) if step == 'upgrade' else (command.downgrade, NEW, OLD)
    if step == 'upgrade': command.downgrade(config, start)
    theme = CUSTOM if step == 'upgrade' else {**CUSTOM, 'colors': {**CUSTOM['colors'], 'frame': '#334455'}}
    failures = []
    def run():
        try: change(config, target)
        except Exception as error: failures.append(error)
    with engine.connect() as db:
        db.execute(text('UPDATE appearance_settings SET theme=CAST(:theme AS jsonb),revision=8 WHERE id=1'), {'theme': json.dumps(theme)})
        worker = threading.Thread(target=run); worker.start()
        with engine.connect() as watch:
            for _ in range(100):
                waiting = watch.scalar(text("SELECT count(*) FROM pg_locks WHERE relation='appearance_settings'::regclass AND mode='AccessExclusiveLock' AND NOT granted"))
                watch.rollback()
                if waiting: break
                worker.join(.1)
        assert waiting == 1 and worker.is_alive()
        db.commit()
    worker.join(30)
    assert not worker.is_alive() and not failures
    assert (json.loads(row()[0]), row()[1]) == (CUSTOM, 8 if step == 'upgrade' else 9)

"""Appearance previews never write; applying is private, atomic and conflict checked."""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from relicrat.appearance import SaveAppearance, save_appearance
from relicrat.theme_values import DEFAULT_THEME, PRESETS, STORED_DEFAULT
from test_copy_details import context

URL = os.getenv('TEST_DATABASE_URL')
pytestmark = pytest.mark.skipif(not URL, reason='TEST_DATABASE_URL not configured')
BASE = '/api/v1/appearance'


@pytest.fixture(autouse=True)
def appearance_reset():
    if not URL: yield; return
    engine = create_engine(URL)
    def reset():
        with engine.begin() as db:
            db.execute(text('UPDATE appearance_settings SET theme=CAST(:theme AS jsonb),revision=0 WHERE id=1'), {'theme':json.dumps(DEFAULT_THEME)})
    reset()
    yield
    reset(); engine.dispose()


def test_preview_apply_noop_conflict_and_owner_boundary(context):
    api, engine, create = context
    copy = create(title='Synthetic unchanged collectible')
    before = api.get(BASE).json()
    assert before['revision'] == 0 and before['theme'] == DEFAULT_THEME
    preview = api.post(BASE+'/preview', json={'theme':PRESETS[2]})
    assert preview.status_code == 200 and preview.json()['styles']['colorScheme'] == 'dark'
    assert api.get(BASE).json() == before
    save = api.post(BASE, json={'theme':PRESETS[2], 'expected_revision':0})
    assert save.status_code == 200 and save.json()['revision'] == 1
    assert api.post(BASE, json={'theme':PRESETS[2], 'expected_revision':1}).json() == save.json()
    assert api.post(BASE, json={'theme':DEFAULT_THEME, 'expected_revision':0}).status_code == 409
    assert api.get(BASE).json()['theme'] == PRESETS[2]
    assert api.get('/api/v1/inventory/'+copy['id']).json() == copy
    with engine.connect() as db:
        assert db.scalar(text('SELECT revision FROM appearance_settings WHERE id=1')) == 1
    api.headers.pop('Authorization')
    for path in (BASE, BASE+'/preview'):
        assert api.get(path).status_code == 401
        assert api.post(path, json={'theme':DEFAULT_THEME,'expected_revision':1}).status_code == 401


def test_invalid_theme_never_writes_and_error_explains_contrast(context):
    api, _, _ = context
    before = api.get(BASE).json()
    bad = {**DEFAULT_THEME, 'colors':{**DEFAULT_THEME['colors'], 'ink':'#ffffff'}}
    for path in (BASE, BASE+'/preview'):
        payload = {'theme':bad, **({'expected_revision':0} if path == BASE else {})}
        response = api.post(path,json=payload)
        assert response.status_code == 422 and 'contrast' in response.json()['detail']
    for payload in ({'theme':DEFAULT_THEME,'expected_revision':True}, {'theme':{**DEFAULT_THEME,'css':'bad'},'expected_revision':0}):
        assert api.post(BASE,json=payload).status_code == 422
    assert api.get(BASE).json() == before


def test_direct_sql_bounds(context):
    _, engine, _ = context
    bad_themes = [None, {}, [], {**DEFAULT_THEME,'font':'https://example.test/font'},
                  {**DEFAULT_THEME,'colors':{}}, {**DEFAULT_THEME,'colors':{**DEFAULT_THEME['colors'],'page':None}},
                  {**DEFAULT_THEME,'colors':{**DEFAULT_THEME['colors'],'page':'url(secret)'}},
                  {**DEFAULT_THEME,'colors':{**DEFAULT_THEME['colors'],'extra':'#ffffff'}},
                  *[{**DEFAULT_THEME,'colors':{**DEFAULT_THEME['colors'],'frame':frame}} for frame in (None, '', 41, '#29483', '#29483E ', 'red', ['#29483E'])],
                  {**DEFAULT_THEME,'frame':'#29483E'}, {**DEFAULT_THEME,'css':'display:none'}, {**DEFAULT_THEME,'schema_version':True}]
    for theme in bad_themes:
        with pytest.raises(DBAPIError), engine.begin() as db:
            db.execute(text('UPDATE appearance_settings SET theme=CAST(:theme AS jsonb) WHERE id=1'),{'theme':json.dumps(theme)})
    with pytest.raises(DBAPIError), engine.begin() as db:
        db.execute(text('UPDATE appearance_settings SET revision=-1 WHERE id=1'))


def test_failed_commit_rolls_back(context):
    api, engine, _ = context
    before = api.get(BASE).json()
    def fail(connection): raise RuntimeError('Synthetic commit failure')
    with Session(engine) as db:
        event.listen(engine,'commit',fail)
        try:
            with pytest.raises(RuntimeError, match='Synthetic commit failure'):
                save_appearance(SaveAppearance(theme=PRESETS[1],expected_revision=0),db)
        finally: event.remove(engine,'commit',fail)
    assert api.get(BASE).json() == before


def test_concurrent_theme_apply_only_one_wins(context):
    _, engine, _ = context
    barrier = Barrier(2)
    def apply(theme):
        with Session(engine) as db:
            barrier.wait(timeout=10)
            try: return save_appearance(SaveAppearance(theme=theme, expected_revision=0), db)['revision']
            except HTTPException as error: return error.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(apply, PRESETS[1:]))
    assert sorted(results) == [1,409]


def test_a_filled_in_frame_is_not_a_change_and_a_chosen_one_is(context):
    api, engine, _ = context
    def stored():
        with engine.connect() as db:
            return tuple(db.execute(text('SELECT theme,revision,xmin::text FROM appearance_settings WHERE id=1')).one())
    old = {**PRESETS[2], 'name': 'Mine', 'colors': {key: value for key, value in PRESETS[2]['colors'].items() if key != 'frame'}}
    for theme in (STORED_DEFAULT, old):
        with engine.begin() as db:
            db.execute(text('UPDATE appearance_settings SET theme=CAST(:theme AS jsonb),revision=4 WHERE id=1'), {'theme': json.dumps(theme)})
        before = stored()
        read = api.get(BASE).json()
        assert read['revision'] == 4 and read['theme']['colors']['frame'] and stored() == before
        # Neither the complete theme nor an older file of it writes anything.
        for same in (read['theme'], theme):
            assert api.post(BASE, json={'theme': same, 'expected_revision': 4}).json()['revision'] == 4
        assert stored() == before
        chosen = {**read['theme'], 'colors': {**read['theme']['colors'], 'frame': '#334455'}}
        saved = api.post(BASE, json={'theme': chosen, 'expected_revision': 4}).json()
        assert saved['revision'] == 5 and saved['theme'] == chosen and saved['styles']['--frame'] == '#334455'
        assert stored()[:2] == (chosen, 5)
        assert api.post(BASE, json={'theme': read['theme'], 'expected_revision': 4}).status_code == 409
        restored = api.post(BASE, json={'theme': api.get(BASE).json()['default_theme'], 'expected_revision': 5}).json()
        assert restored['revision'] == 6 and restored['theme'] == DEFAULT_THEME == stored()[0]

"""Contents-check naming, immutable history and legacy request recovery."""
import uuid

import pytest
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from test_reconciliation import setup as reconciliation_setup
from test_storage import setup as storage_setup, assign, history
from relicrat.models import LocationAudit, OwnedCopy
from relicrat.location_audits import digest


@pytest.fixture
def setup(storage_setup):
    api, engine, cid, _, _, locations = storage_setup
    location = locations[0]['id']
    with Session(engine) as db:
        copy = db.get(OwnedCopy, cid)
        copy.ownership_status = 'owned'
        copy.collection_type = 'comic'
        copy.provisional_title = 'Synthetic series'
        copy.comic_details = {'issue_number': '300', 'publisher': 'Synthetic publisher'}
        db.commit()
    assert assign(api, cid, location, 0).status_code == 200
    try:
        yield api, engine, cid, f'/api/v1/storage-locations/{location}/audits'
    finally:
        with engine.begin() as conn:
            conn.execute(delete(LocationAudit).where(LocationAudit.location_id == uuid.UUID(location)))


def submission(snapshot, cid):
    return {'request_id': str(uuid.uuid4()), 'snapshot': snapshot, 'found_ids': [str(cid)], 'extras': []}


def test_naming_snapshot_and_save_preserve_storage(setup):
    api, engine, cid, path = setup
    preview = api.get(path).json()
    row = preview['copies'][0]
    assert row['title'] == 'Synthetic series'
    assert row['collection_type'] == 'comic'
    assert row['comic_details'] == {'issue_number': '300'}
    assert row['record_details'] == {}
    before = api.get(f'/api/v1/inventory/{cid}').json()
    movements = history(api, cid)
    payload = submission(preview['snapshot'], cid)
    saved = api.post(path, json=payload)
    assert saved.status_code == 200, saved.text
    assert saved.json()['copies'] == [{**row, 'found': True}]
    assert api.get(f'/api/v1/inventory/{cid}').json() == before
    assert history(api, cid) == movements
    with Session(engine) as db:
        copy = db.get(OwnedCopy, cid)
        copy.comic_details = {'issue_number': '#301'}
        db.commit()
    current = api.get(path).json()
    assert current['snapshot'] != preview['snapshot']
    assert api.post(path, json=submission(preview['snapshot'], cid)).status_code == 409
    assert api.post(path, json=payload).json() == saved.json()
    assert api.get(f"{path}/{payload['request_id']}").json() == saved.json()
    with Session(engine) as db:
        copy = db.get(OwnedCopy, cid)
        copy.collection_type = 'record'
        copy.record_details = {'artist': 'Synthetic artist', 'format': 'LP'}
        db.commit()
    album = api.get(path).json()
    assert album['copies'][0]['record_details'] == {'artist': 'Synthetic artist'}
    assert album['snapshot'] != current['snapshot']
    with Session(engine) as db:
        db.get(OwnedCopy, cid).record_details = {'artist': 'Another synthetic artist'}
        db.commit()
    assert api.get(path).json()['snapshot'] != album['snapshot']
    assert api.post(path, json=submission(album['snapshot'], cid)).status_code == 409
    with Session(engine) as db:
        copy = db.get(OwnedCopy, cid)
        copy.provisional_title = None
        copy.description = 'Synthetic description-only copy'
        db.commit()
    description = api.get(path).json()['copies'][0]
    assert description['title'] == 'Synthetic description-only copy'
    assert description['title_is_description'] is True
    current = api.get(path).json()
    missing = {**submission(current['snapshot'], cid), 'found_ids': []}
    assert api.post(path, json=missing).status_code == 200
    resolved = api.post(f"{path}/{missing['request_id']}/resolutions", json={'action': 'found', 'copy_id': str(cid)})
    assert resolved.status_code == 200, resolved.text
    observation = resolved.json()['resolutions'][f'missing:{cid}']
    for key in ('title', 'edition', 'collection_type', 'record_details', 'comic_details', 'title_is_description'):
        assert observation[key] == description[key]


def test_old_stored_result_and_old_pending_requests(setup):
    api, engine, cid, path = setup
    row = api.get(path).json()['copies'][0]
    legacy = {key: row[key] for key in ('id', 'title', 'edition', 'storage_revision')}
    payload = {**submission(digest([legacy]), cid), 'found_ids': []}
    result = {'copies': [{**legacy, 'found': False}], 'extras': []}
    with Session(engine) as db:
        location = db.get(OwnedCopy, cid).storage_location_id
        db.add(LocationAudit(id=uuid.UUID(payload['request_id']), location_id=location,
                             request_digest=digest(payload), result=result))
        db.commit()
    stored = api.get(f"{path}/{payload['request_id']}").json()
    assert stored['copies'] == result['copies']
    assert stored['resolutions'] == {}
    assert api.get(path).json()['latest'] == stored
    assert api.post(path, json=payload).json() == stored
    # A pending request that never reached the old server is refused, not silently reinterpreted.
    assert api.post(path, json={**payload, 'request_id': str(uuid.uuid4())}).status_code == 409
    with Session(engine) as db:
        assert db.scalar(select(LocationAudit.result).where(LocationAudit.id == uuid.UUID(payload['request_id']))) == result

    resolved = api.post(f"{path}/{payload['request_id']}/resolutions", json={'action': 'found', 'copy_id': str(cid)})
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()['copies'] == result['copies']
    observation = resolved.json()['resolutions'][f'missing:{cid}']
    assert observation['collection_type'] == 'comic'
    assert observation['comic_details'] == {'issue_number': '300'}
    for key in ('title', 'edition', 'collection_type', 'record_details', 'comic_details'):
        assert observation[key] == row[key]
    assert 'title_is_description' not in observation
    assert observation['record_details'] == {}

"""Atomic selections, retained per-copy history and overlapping PostgreSQL writes."""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from time import monotonic, sleep

import pytest
from sqlalchemy import delete, text
from test_reconciliation import setup as reconciliation_setup, request as reconcile
from relicrat.models import CopyLocationEvent, MediaAsset, OwnedCopy

pytestmark = pytest.mark.skipif(not os.getenv('TEST_DATABASE_URL'), reason='Requires disposable PostgreSQL')
BASE = '/api/v1/inventory'
LOC = '/api/v1/storage-locations'


@pytest.fixture
def selection(reconciliation_setup):
    api, engine, _, items, release = reconciliation_setup
    copies = [api.post(BASE, json={'title': f'Synthetic bulk copy {i}'}).json() for i in range(2)]
    locations = [api.post(LOC, json={'name': f'Synthetic bulk box {i}'}).json() for i in range(2)]
    ids = [uuid.UUID(c['id']) for c in copies]
    try:
        yield api, engine, copies, locations, items, release
    finally:
        from relicrat.models import ReconciliationEvent, StorageLocation
        with engine.begin() as db:
            for model in (CopyLocationEvent, MediaAsset, ReconciliationEvent):
                db.execute(delete(model).where(model.owned_copy_id.in_(ids)))
            db.execute(delete(OwnedCopy).where(OwnedCopy.id.in_(ids)))
            db.execute(delete(StorageLocation).where(StorageLocation.id.in_([uuid.UUID(l['id']) for l in locations])))


def reviewed(api, destination):
    path, parent = [], destination
    while parent:
        place = api.get(f'{LOC}/{parent}').json()
        path.insert(0, {'id': place['id'], 'name': place['name']})
        parent = place['parent_id']
    return path


def move(api, destination, copies, path=None):
    return api.post(f'{LOC}/{destination}/move-copies', json={'expected_path': path or reviewed(api, destination), 'copies': [
        {'id': c['id'], 'expected_storage_revision': c['storage_revision']} for c in copies]})


def test_bulk_retains_identity_links_media_and_each_history(selection):
    import io
    from PIL import Image
    api, _, copies, boxes, items, release = selection
    assert reconcile(api, copies[0]['id'], items[0], 0, release).status_code == 200
    image = io.BytesIO(); Image.new('RGB', (2, 2), (23, 44, 88)).save(image, 'PNG')
    photo = api.post(f"{BASE}/{copies[0]['id']}/photos", files={'file': ('synthetic.png', image.getvalue(), 'image/png')}).json()
    originals = [api.get(f"{BASE}/{c['id']}").json() for c in copies]
    for box in boxes:
        response = move(api, box['id'], copies)
        assert response.status_code == 200, response.text
        assert response.json() == {'moved_count': 2, 'unchanged_count': 0}
        copies = [api.get(f"{BASE}/{c['id']}").json() for c in copies]
    for original, copy in zip(originals, copies):
        for key in original.keys() - {'storage_location_id', 'storage_revision', 'updated_at'}:
            assert copy[key] == original[key]
        events = api.get(f"{BASE}/{copy['id']}/locations").json()
        assert [(e['before_revision'], e['after_revision']) for e in events] == [(0, 1), (1, 2)]
        assert [(e['before_location_id'], e['after_location_id']) for e in events] == [(None, boxes[0]['id']), (boxes[0]['id'], boxes[1]['id'])]
    assert api.get(f"{BASE}/{copies[0]['id']}/photos/{photo['id']}").content == image.getvalue()
    assert move(api, boxes[1]['id'], copies).json() == {'moved_count': 0, 'unchanged_count': 2}
    assert len(api.get(f"{BASE}/{copies[0]['id']}/locations").json()) == 2


def test_one_stale_copy_rejects_entire_selection_even_at_destination(selection):
    api, _, copies, boxes, *_ = selection
    assert api.post(f"{BASE}/{copies[1]['id']}/location", json={'storage_location_id': boxes[1]['id'], 'expected_storage_revision': 0}).status_code == 200
    assert move(api, boxes[1]['id'], copies).status_code == 409
    assert api.get(f"{BASE}/{copies[0]['id']}").json()['storage_location_id'] is None
    assert api.get(f"{BASE}/{copies[0]['id']}/locations").json() == []
    assert api.get(f"{BASE}/{copies[1]['id']}").json()['storage_location_id'] == boxes[1]['id']


@pytest.mark.parametrize('changed', ['missing', 'deleted', 'sold'])
def test_unavailable_copy_cannot_partially_move_selection(selection, changed):
    api, engine, copies, boxes, *_ = selection
    if changed == 'missing':
        copies[1] = {**copies[1], 'id': str(uuid.uuid4())}
    else:
        with engine.begin() as db:
            db.execute(text('UPDATE owned_copies SET '+("deleted_at = now()" if changed == 'deleted' else "ownership_status = 'sold'")+ ' WHERE id = :id'), {'id': copies[1]['id']})
    assert move(api, boxes[0]['id'], copies).status_code == 409
    assert api.get(f"{BASE}/{copies[0]['id']}/locations").json() == []


def test_invalid_selection_and_destination(selection):
    api, _, copies, boxes, *_ = selection
    path = f"{LOC}/{boxes[0]['id']}/move-copies"
    for value in [[], [{'id': copies[0]['id'], 'expected_storage_revision': 0}]*2,
                  [{'id': str(uuid.uuid4()), 'expected_storage_revision': 0} for _ in range(101)],
                  [{'id': copies[0]['id'], 'expected_storage_revision': True}],
                  [{'id': copies[0]['id'], 'expected_storage_revision': -1}]]:
        assert api.post(path, json={'expected_path': reviewed(api, boxes[0]['id']), 'copies': value}).status_code == 422
    valid = [{'id': c['id'], 'expected_storage_revision': 0} for c in copies]
    step = reviewed(api, boxes[0]['id'])[0]
    assert api.post(path, json={'copies': valid}).status_code == 422
    for value in [[], [step]*101, [{'id': step['id']}], [{**step, 'extra': 1}]]:
        assert api.post(path, json={'expected_path': value, 'copies': valid}).status_code == 422
    missing = str(uuid.uuid4())
    assert move(api, missing, copies, [{'id': missing, 'name': 'Synthetic missing'}]).status_code == 404
    assert all(api.get(f"{BASE}/{c['id']}/locations").json() == [] for c in copies)


def test_overlapping_batches_serialize_without_partial_moves(selection):
    api, _, copies, boxes, *_ = selection
    start = Barrier(2)
    def submit(index):
        start.wait(timeout=10)
        return move(api, boxes[index]['id'], copies if index == 0 else list(reversed(copies)))
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(submit, [0, 1]))
    assert sorted(r.status_code for r in responses) == [200, 409]
    destination = boxes[next(i for i,r in enumerate(responses) if r.status_code == 200)]['id']
    for copy in copies:
        assert api.get(f"{BASE}/{copy['id']}").json()['storage_location_id'] == destination
        assert len(api.get(f"{BASE}/{copy['id']}/locations").json()) == 1


@pytest.fixture
def nested(selection):
    """Synthetic room / shelf / box, plus another room with the same name."""
    api, engine, copies, *_ = selection
    places = {}
    for key, name, parent in [('room', 'Synthetic room', None), ('twin', 'Synthetic room', None),
                              ('shelf', 'Synthetic shelf', 'room'), ('box', 'Synthetic box', 'shelf')]:
        places[key] = api.post(LOC, json={'name': name, 'parent_id': places[parent]['id'] if parent else None}).json()
    try:
        yield api, engine, copies, places
    finally:
        with engine.begin() as db:
            ids = [uuid.UUID(c['id']) for c in copies]
            db.execute(delete(CopyLocationEvent).where(CopyLocationEvent.owned_copy_id.in_(ids)))
            db.execute(text('UPDATE owned_copies SET storage_location_id = NULL WHERE id = ANY(:ids)'), {'ids': ids})
            for key in ('box', 'shelf', 'room', 'twin'):
                db.execute(text('DELETE FROM storage_locations WHERE id = :id'), {'id': places[key]['id']})


def change(api, place, **fields):
    current = {'name': place['name'], 'parent_id': place['parent_id']}
    return api.post(f"{LOC}/{place['id']}", json={**current, **fields, 'expected_name': place['name'],
                                                 'expected_parent_id': place['parent_id']})


def unmoved(api, copies):
    for copy in copies:
        saved = api.get(f"{BASE}/{copy['id']}").json()
        assert (saved['storage_location_id'], saved['storage_revision']) == (None, 0)
        assert api.get(f"{BASE}/{copy['id']}/locations").json() == []


@pytest.mark.parametrize('place,field,value', [
    ('box', 'name', 'Synthetic renamed'), ('shelf', 'name', 'Synthetic renamed'), ('room', 'name', 'Synthetic renamed'),
    ('box', 'parent_id', 'room'), ('box', 'parent_id', None), ('shelf', 'parent_id', 'twin'), ('room', 'parent_id', 'twin'),
])
def test_changed_destination_path_requires_new_review(nested, place, field, value):
    api, _, copies, places = nested
    box = places['box']['id']
    path = reviewed(api, box)
    assert [step['name'] for step in path] == ['Synthetic room', 'Synthetic shelf', 'Synthetic box']
    value = places[value]['id'] if value in places else value
    assert change(api, places[place], **{field: value}).status_code == 200
    response = move(api, box, copies, path)
    assert response.status_code == 409
    assert response.json()['detail'].startswith('The destination changed. No copies moved.')
    unmoved(api, copies)
    assert move(api, box, copies).json() == {'moved_count': 2, 'unchanged_count': 0}
    copies = [api.get(f"{BASE}/{c['id']}").json() for c in copies]
    # Already-placed copies need a current review too, and still add no history.
    assert move(api, box, copies, path).status_code == 409
    assert move(api, box, copies).json() == {'moved_count': 0, 'unchanged_count': 2}
    assert all(len(api.get(f"{BASE}/{c['id']}/locations").json()) == 1 for c in copies)


def test_partial_or_mismatched_path_is_rejected(nested):
    api, _, copies, places = nested
    path = reviewed(api, places['box']['id'])
    for wrong in [path[1:], path[:-1], path[::-1], [path[0], *path], [{**path[0], 'id': places['twin']['id']}, *path[1:]]]:
        assert move(api, places['box']['id'], copies, wrong).status_code == 409
    unmoved(api, copies)


def wait_for_lock(engine):
    """Return once another connection to this disposable database is waiting on a lock."""
    deadline = monotonic() + 10
    while monotonic() < deadline:
        with engine.connect() as db:
            if db.scalar(text("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")):
                return
        sleep(0.02)
    raise AssertionError('Expected a concurrent request to wait on a lock')


@pytest.mark.parametrize('statement', ["name = 'Synthetic renamed'", 'parent_id = :twin'])
def test_uncommitted_ancestor_change_is_seen_before_moving(nested, statement):
    api, engine, copies, places = nested
    box, path = places['box']['id'], reviewed(api, places['box']['id'])
    with ThreadPoolExecutor(max_workers=1) as pool:
        with engine.begin() as db:
            db.execute(text(f'UPDATE storage_locations SET {statement} WHERE id = :id'),
                       {'id': places['room']['id'], **({'twin': places['twin']['id']} if ':twin' in statement else {})})
            pending = pool.submit(move, api, box, copies, path)
            wait_for_lock(engine)
        assert pending.result(timeout=10).status_code == 409
    unmoved(api, copies)


def test_ancestor_change_waits_for_a_validated_move(nested):
    api, engine, copies, places = nested
    box, path = places['box']['id'], reviewed(api, places['box']['id'])
    with ThreadPoolExecutor(max_workers=2) as pool:
        with engine.begin() as db:
            # Pause the move after its path check, while it records history.
            db.execute(text('LOCK TABLE copy_location_events IN SHARE MODE'))
            moving = pool.submit(move, api, box, copies, path)
            wait_for_lock(engine)
            renaming = pool.submit(change, api, places['room'], name='Synthetic renamed')
            sleep(0.3)
            assert not renaming.done()
        assert moving.result(timeout=10).json() == {'moved_count': 2, 'unchanged_count': 0}
        assert renaming.result(timeout=10).status_code == 200

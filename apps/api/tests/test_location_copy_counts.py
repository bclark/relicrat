"""Direct location counts share the inventory's soft-deletion boundary."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import event, update

from relicrat.models import OwnedCopy
from test_inventory_api import client, pytestmark  # noqa: F401

LOC = '/api/v1/storage-locations'
INV = '/api/v1/inventory'


def test_direct_counts_zero_nested_removed_unassigned_and_paging(client):
    api, connection = client
    roots = [api.post(LOC, json={'name': f'Count shelf {i}'}).json() for i in range(23)]
    nested = api.post(LOC, json={'name': 'Nested box', 'parent_id': roots[0]['id']}).json()
    expected = {row['id']: 0 for row in [*roots, nested]}
    for target, removed in [(roots[0]['id'], False), (roots[0]['id'], True),
                            (nested['id'], False), (nested['id'], False),
                            (None, False), (None, True)]:
        copy = api.post(INV, json={'title': 'Synthetic counted copy'}).json()
        if target:
            assert api.post(f"{INV}/{copy['id']}/location", json={
                'storage_location_id': target, 'expected_storage_revision': 0}).status_code == 200
        if removed:
            connection.execute(update(OwnedCopy).where(OwnedCopy.id == uuid.UUID(copy['id']))
                               .values(deleted_at=datetime.now(timezone.utc)))
        elif target:
            expected[target] += 1
            if target == roots[0]['id']:
                connection.execute(update(OwnedCopy).where(OwnedCopy.id == uuid.UUID(copy['id']))
                                   .values(ownership_status='sold'))

    for filters in ({'root_only': True}, {'parent_id': roots[0]['id']}):
        full = api.get(LOC, params={**filters, 'limit': 100}).json()
        for offset in range(0, len(full), 20):
            page = api.get(LOC, params={**filters, 'limit': 20, 'offset': offset}).json()
            assert page == full[offset:offset + 20]
            counts = api.get(f'{LOC}/copy-counts', params=[
                ('location_id', row['id']) for row in page]).json()
            assert counts['locations'] == {row['id']: expected[row['id']] for row in page}
            assert counts['unassigned'] is None
            for row in page:
                copies = api.get(INV, params={'storage_location_id': row['id']}).json()
                assert counts['locations'][row['id']] == len(copies)

    unassigned = api.get(f'{LOC}/copy-counts', params={'include_unassigned': True}).json()
    assert unassigned == {'locations': {}, 'unassigned': 1}
    assert len(api.get(INV, params={'unassigned': True}).json()) == unassigned['unassigned']

    # Count actual SELECTs for a full directory page and an unassigned count.
    statements = []
    def record(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith('SELECT'):
            statements.append(statement)
    event.listen(connection.engine, 'before_cursor_execute', record)
    try:
        response = api.get(f'{LOC}/copy-counts', params=[
            *[('location_id', row['id']) for row in roots[:20]], ('include_unassigned', 'true')])
        assert response.status_code == 200, response.text
    finally:
        event.remove(connection.engine, 'before_cursor_execute', record)
    assert len(statements) == 1, statements
    assert response.json()['unassigned'] == 1
    assert len(response.json()['locations']) == 20


def test_count_read_is_bounded_and_does_not_change_location_responses(client):
    api, _ = client
    location = api.post(LOC, json={'name': 'Empty shelf'}).json()
    assert api.get(LOC).json() == [location]
    assert api.get(f"{LOC}/{location['id']}").json() == location
    assert api.get(f'{LOC}/copy-counts').json() == {'locations': {}, 'unassigned': None}
    assert api.get(f'{LOC}/copy-counts', params={'location_id': 'bad'}).status_code == 422
    assert api.get(f'{LOC}/copy-counts', params=[('location_id', location['id'])] * 101).status_code == 422


def test_counts_require_owner_and_return_only_requested_locations(client):
    api, _ = client
    first = api.post(LOC, json={'name': 'First shelf'}).json()
    second = api.post(LOC, json={'name': 'Second shelf'}).json()
    result = api.get(f'{LOC}/copy-counts', params={'location_id': first['id']})
    assert result.status_code == 200, result.text  # Must not reach /{location_id}.
    assert result.json() == {'locations': {first['id']: 0}, 'unassigned': None}
    assert second['id'] not in result.json()['locations']
    for header in ('', 'Bearer invalid'):
        response = api.get(f'{LOC}/copy-counts?location_id=bad', headers={'Authorization': header})
        assert response.status_code == 401
    assert api.post(f'{LOC}/copy-counts', json={}).status_code == 422
    assert api.get(f'{LOC}/copy-counts/extra').status_code == 404

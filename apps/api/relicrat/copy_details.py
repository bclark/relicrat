"""Atomic, revision-checked edits to the physical copy's own labels."""
from uuid import UUID
from sqlalchemy import select
from sqlalchemy.orm import Session
from relicrat.catalog_cover import stage_cover
from relicrat.models import CopyDetailEvent, MediaAsset, OwnedCopy


class DetailError(Exception):
    def __init__(self, status_code: int, detail: str):
        self.status_code = status_code
        self.detail = detail


def lock_current(db: Session, copy_id: UUID, expected_details_revision: int, expected_identification_revision: int) -> OwnedCopy:
    copy = db.scalar(select(OwnedCopy).where(OwnedCopy.id == copy_id)
                     .with_for_update().execution_options(populate_existing=True))
    if copy is None or copy.deleted_at is not None:
        raise DetailError(404, 'Copy not found')
    if (copy.details_revision, copy.identification_revision) != (expected_details_revision, expected_identification_revision):
        raise DetailError(409, 'This copy changed elsewhere. Reload the copy before editing its details.')
    return copy


def has_photo(db: Session, copy_id: UUID) -> bool:
    return db.scalar(select(MediaAsset.id).where(MediaAsset.owned_copy_id == copy_id).limit(1)) is not None


def save_details(db: Session, copy_id: UUID, title: str | None, edition_label: str | None,
                 expected_details_revision: int, expected_identification_revision: int, *,
                 collection_type: str | None = None, record_details: dict | None = None, comic_details: dict | None = None, movie_details: dict | None = None,
                 game_contents: dict | None = None, barcode: dict | None = None, catalog_cover=None, custom_details: dict | None = None, expected_type_revision: int | None = None) -> OwnedCopy:
    try:
        copy = lock_current(db, copy_id, expected_details_revision, expected_identification_revision)
        if not title and not (copy.description or '').strip() and not has_photo(db, copy_id):
            raise DetailError(422, 'Keep a title, notes or a photo so this copy can be recognized.')
        next_type = copy.collection_type if collection_type is None else collection_type
        next_record = copy.record_details if record_details is None else record_details
        next_comic = copy.comic_details if comic_details is None else comic_details
        next_movie = copy.movie_details if movie_details is None else movie_details
        from relicrat.custom_collections import validate_observations
        next_custom = copy.custom_details if custom_details is None else custom_details
        validate_observations(db,copy.custom_collection_id,title,next_custom,expected_type_revision)
        if copy.custom_collection_id is not None and next_type != 'other':
            raise DetailError(422,'This figure belongs to a custom collection; its type cannot be replaced here.')
        next_game_contents = copy.game_contents if game_contents is None else game_contents
        if next_type == 'game' and not title:
            raise DetailError(422, 'A game title is required.')
        if next_type != 'game' and (copy.game_contents or next_game_contents):
            raise DetailError(422, 'Clear the saved game contents before changing collection type.')
        next_barcode = copy.barcode if barcode is None else barcode
        if (copy.provisional_title, copy.edition_label, copy.collection_type, copy.record_details, copy.comic_details, copy.movie_details, copy.barcode, copy.custom_details, copy.game_contents) == (title, edition_label, next_type, next_record, next_comic, next_movie, next_barcode, next_custom, next_game_contents):
            with stage_cover(db,copy,next_type,catalog_cover):
                db.commit()
            return copy
        db.add(CopyDetailEvent(owned_copy_id=copy.id,
            before_custom_details=copy.custom_details if copy.custom_collection_id else None, after_custom_details=next_custom if copy.custom_collection_id else None,
            before_barcode=copy.barcode, after_barcode=next_barcode,
            before_title=copy.provisional_title, after_title=title,
            before_collection_type=copy.collection_type, after_collection_type=next_type,
            before_record_details=copy.record_details, after_record_details=next_record,
            before_comic_details=copy.comic_details, after_comic_details=next_comic,
            before_game_contents=copy.game_contents, after_game_contents=next_game_contents,
            before_movie_details=copy.movie_details, after_movie_details=next_movie,
            before_edition_label=copy.edition_label, after_edition_label=edition_label,
            identification_revision=copy.identification_revision,
            before_revision=copy.details_revision, after_revision=copy.details_revision + 1))
        copy.custom_details = next_custom
        copy.barcode = next_barcode
        copy.collection_type = next_type
        copy.record_details = next_record
        copy.comic_details = next_comic
        copy.movie_details = next_movie
        copy.game_contents = next_game_contents
        copy.provisional_title = title
        copy.edition_label = edition_label
        copy.details_revision += 1
        with stage_cover(db,copy,next_type,catalog_cover):
            db.commit()
        return copy
    except Exception:
        db.rollback()
        raise


def save_notes(db: Session, copy_id: UUID, notes: str | None,
               expected_details_revision: int, expected_identification_revision: int) -> OwnedCopy:
    """Change only the note, its revision and its history. The event repeats every other detail unchanged."""
    try:
        copy = lock_current(db, copy_id, expected_details_revision, expected_identification_revision)
        if (copy.description or '').strip() == (notes or ''):
            db.commit()
            return copy
        # The row lock holds until commit, and the media trigger takes the same lock,
        # so a title, match or photo seen here cannot disappear before this is saved.
        if not notes and not (copy.provisional_title or '').strip() and copy.catalog_item_id is None and not has_photo(db, copy_id):
            raise DetailError(422, 'This note is all that identifies this copy. Add a title or a photo before removing it.')
        custom = copy.custom_details if copy.custom_collection_id else None
        db.add(CopyDetailEvent(owned_copy_id=copy.id,
            # An empty string records "no note"; NULL is kept for events that say nothing about notes.
            before_description=copy.description or '', after_description=notes or '',
            before_custom_details=custom, after_custom_details=custom,
            before_barcode=copy.barcode, after_barcode=copy.barcode,
            before_title=copy.provisional_title, after_title=copy.provisional_title,
            before_collection_type=copy.collection_type, after_collection_type=copy.collection_type,
            before_record_details=copy.record_details, after_record_details=copy.record_details,
            before_comic_details=copy.comic_details, after_comic_details=copy.comic_details,
            before_game_contents=copy.game_contents, after_game_contents=copy.game_contents,
            before_movie_details=copy.movie_details, after_movie_details=copy.movie_details,
            before_edition_label=copy.edition_label, after_edition_label=copy.edition_label,
            identification_revision=copy.identification_revision,
            before_revision=copy.details_revision, after_revision=copy.details_revision + 1))
        copy.description = notes
        copy.details_revision += 1
        db.commit()
        return copy
    except Exception:
        db.rollback()
        raise

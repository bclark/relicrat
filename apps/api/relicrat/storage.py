"""Nested locations and transactional manual copy movements."""
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import func, literal, null, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from relicrat.database import get_db
from relicrat.models import CopyLocationEvent, OwnedCopy, StorageLocation

router = APIRouter(prefix="/api/v1/storage-locations", tags=["storage"])


class CreateLocation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=250)
    parent_id: UUID | None = None
    kind: str | None = Field(default=None, max_length=100)
    description: str | None = Field(default=None, max_length=10000)


class UpdateLocation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]
    parent_id: UUID | None
    expected_name: str = Field(max_length=250)
    expected_parent_id: UUID | None


class LocationInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    parent_id: UUID | None
    name: str
    kind: str | None
    description: str | None
    created_at: datetime
    updated_at: datetime


@router.post("", response_model=LocationInfo, status_code=201)
def create_location(payload: CreateLocation, db: Session = Depends(get_db)):
    try:
        if payload.parent_id is not None and db.get(StorageLocation, payload.parent_id) is None:
            raise HTTPException(status_code=404, detail="Parent location not found")
        location = StorageLocation(**payload.model_dump())
        db.add(location)
        db.commit()
        return location
    except Exception:
        db.rollback()
        raise


@router.get("", response_model=list[LocationInfo])
def list_locations(
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    parent_id: UUID | None = None,
    root_only: bool = False,
    db: Session = Depends(get_db),
):
    locations = select(StorageLocation)
    if parent_id is not None:
        locations = locations.where(StorageLocation.parent_id == parent_id)
    elif root_only:
        locations = locations.where(StorageLocation.parent_id.is_(None))
    return list(db.scalars(
        locations.order_by(StorageLocation.created_at, StorageLocation.id).limit(limit).offset(offset)
    ).all())


class CopyCounts(BaseModel):
    locations: dict[UUID, int]  # Copies placed directly in each requested location.
    totals: dict[UUID, int]  # The same copies plus those in every location nested inside it.
    unassigned: int | None


@router.get("/copy-counts", response_model=CopyCounts)
def copy_counts(
    location_id: Annotated[list[UUID], Query(max_length=100)] = [],
    include_unassigned: bool = False,
    db: Session = Depends(get_db),
):
    """One bounded aggregate for a directory page, counting direct and nested copies."""
    placement = OwnedCopy.storage_location_id
    # Each requested location paired with itself and everything below it. UNION drops
    # repeated pairs, so the walk ends even if stored parents ever form a cycle.
    inside = select(
        StorageLocation.id.label("requested"), StorageLocation.id.label("place"),
    ).where(StorageLocation.id.in_(location_id)).cte("inside", recursive=True)
    inside = inside.union(
        select(inside.c.requested, StorageLocation.id).where(StorageLocation.parent_id == inside.c.place))
    rows = db.execute(
        select(inside.c.requested, func.count().label("total"),
               func.count().filter(inside.c.place == inside.c.requested).label("direct"))
        .join(OwnedCopy, placement == inside.c.place)
        .where(OwnedCopy.deleted_at.is_(None))
        .group_by(inside.c.requested)
        .union_all(
            select(null(), func.count(), literal(0)).select_from(OwnedCopy)
            .where(OwnedCopy.deleted_at.is_(None), placement.is_(None), literal(include_unassigned)))
    ).all()
    counts = {requested: (total, direct) for requested, total, direct in rows}
    return CopyCounts(
        locations={ident: counts.get(ident, (0, 0))[1] for ident in location_id},
        totals={ident: counts.get(ident, (0, 0))[0] for ident in location_id},
        unassigned=counts[None][0] if include_unassigned else None,
    )


@router.get("/{location_id}", response_model=LocationInfo)
def get_location(location_id: UUID, db: Session = Depends(get_db)):
    location = db.get(StorageLocation, location_id)
    if location is None:
        raise HTTPException(status_code=404, detail="Location not found")
    return location


@router.post("/{location_id}", response_model=LocationInfo)
def update_location(location_id: UUID, payload: UpdateLocation, db: Session = Depends(get_db)):
    try:
        location = db.scalar(select(StorageLocation).where(StorageLocation.id == location_id).with_for_update())
        if location is None:
            raise HTTPException(status_code=404, detail="Location not found")
        if (location.name, location.parent_id) == (payload.name, payload.parent_id):
            db.commit()
            return location
        if (location.name, location.parent_id) != (payload.expected_name, payload.expected_parent_id):
            raise HTTPException(status_code=409, detail="This location changed. Reopen it and review its current path.")
        if payload.parent_id == location_id:
            raise HTTPException(status_code=409, detail="A location cannot be inside itself or one of its nested locations.")
        if payload.parent_id is not None and db.get(StorageLocation, payload.parent_id) is None:
            raise HTTPException(status_code=404, detail="Parent location not found")
        location.name = payload.name
        location.parent_id = payload.parent_id
        db.commit()
        return location
    except IntegrityError as error:
        db.rollback()
        # The existing serialized graph trigger is authoritative for concurrent moves.
        diagnostic = getattr(error.orig, "diag", None)
        if (getattr(error.orig, "sqlstate", None) == "23514"
                and (getattr(diagnostic, "message_primary", "") or "").startswith("storage location hierarchy contains a cycle")):
            raise HTTPException(status_code=409, detail="A location cannot be inside itself or one of its nested locations.") from error
        raise
    except Exception:
        db.rollback()
        raise


class AssignmentError(Exception):
    def __init__(self, status_code: int, detail: str):
        self.status_code = status_code
        self.detail = detail


def stage_location_assignment(db: Session, copy: OwnedCopy, location_id: UUID | None) -> None:
    """Stage an explicit move for a locked, revision-checked copy; caller commits."""
    if copy.storage_location_id == location_id:
        return
    db.add(CopyLocationEvent(owned_copy_id=copy.id,
                            before_location_id=copy.storage_location_id, after_location_id=location_id,
                            before_revision=copy.storage_revision, after_revision=copy.storage_revision + 1))
    copy.storage_location_id = location_id
    copy.storage_revision += 1


def assign_location(db: Session, copy_id: UUID, location_id: UUID | None,
                    expected_revision: int) -> OwnedCopy:
    try:
        copy = db.scalar(select(OwnedCopy).where(OwnedCopy.id == copy_id)
                         .with_for_update().execution_options(populate_existing=True))
        if copy is None or copy.deleted_at is not None:
            raise AssignmentError(404, "Collectible not found")
        if copy.storage_revision != expected_revision:
            raise AssignmentError(409, "Stale storage revision; reload the collectible")
        if location_id is not None and db.get(StorageLocation, location_id) is None:
            raise AssignmentError(404, "Location not found")
        if copy.storage_location_id == location_id:
            db.commit()
            return copy
        stage_location_assignment(db, copy, location_id)
        db.commit()
        return copy
    except Exception:
        db.rollback()
        raise


class SelectedCopy(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    expected_storage_revision: int = Field(ge=0, le=2147483646, strict=True)


class PathStep(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    name: str = Field(max_length=250)


class MoveCopies(BaseModel):
    model_config = ConfigDict(extra="forbid")
    # The complete destination path the owner reviewed, outermost location first.
    expected_path: list[PathStep] = Field(min_length=1, max_length=100)
    copies: list[SelectedCopy] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def distinct_copies(self):
        if len({item.id for item in self.copies}) != len(self.copies):
            raise ValueError("Select each physical copy only once")
        return self


@router.post("/{location_id}/move-copies")
def move_copies(location_id: UUID, payload: MoveCopies, db: Session = Depends(get_db)):
    try:
        return assign_locations(db, location_id, payload.copies, payload.expected_path)
    except AssignmentError as error:
        raise HTTPException(error.status_code, error.detail) from None


def lock_reviewed_path(db: Session, location_id: UUID, expected_path: list[PathStep]) -> None:
    """Hold the destination and every ancestor as reviewed until the caller commits.

    Shared row locks block renames, moves and deletion of these locations but not
    other assignments. Take copy locks first, as every other movement does.
    """
    current: UUID | None = location_id
    for step in reversed(expected_path):
        place = None if current is None else db.scalar(
            select(StorageLocation).where(StorageLocation.id == current)
            .with_for_update(read=True).execution_options(populate_existing=True))
        if place is None or (place.id, place.name) != (step.id, step.name):
            break
        current = place.parent_id
    else:
        if current is None:
            return
    raise AssignmentError(409, "The destination changed. No copies moved. Reload and review its current path.")


def assign_locations(db: Session, location_id: UUID, selection: list[SelectedCopy],
                     expected_path: list[PathStep]):
    """Move the reviewed selection atomically; reuse each copy's movement history."""
    try:
        if db.get(StorageLocation, location_id) is None:
            raise AssignmentError(404, "Destination not found. Reload locations before moving copies.")
        revisions = {item.id: item.expected_storage_revision for item in selection}
        # All batch writers take row locks in UUID order, including overlapping selections.
        copies = list(db.scalars(select(OwnedCopy).where(OwnedCopy.id.in_(revisions))
                                .order_by(OwnedCopy.id).with_for_update()
                                .execution_options(populate_existing=True)))
        if len(copies) != len(revisions) or any(
            copy.deleted_at is not None or copy.ownership_status != "owned"
            or copy.storage_revision != revisions[copy.id] for copy in copies
        ):
            raise AssignmentError(409, "Selection changed. No copies moved. Reload the copies and review a new selection.")
        lock_reviewed_path(db, location_id, expected_path)
        moved = 0
        for copy in copies:
            if copy.storage_location_id != location_id:
                stage_location_assignment(db, copy, location_id)
                moved += 1
        db.commit()
        return {"moved_count": moved, "unchanged_count": len(copies) - moved}
    except Exception:
        db.rollback()
        raise

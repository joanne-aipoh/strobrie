from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import space_models, space_schemas
from ..database import get_db

# Staff-only; under /api/pos so nginx keeps it off the public hostnames.
admin_router = APIRouter(prefix="/api/pos/space-bookings", tags=["space-bookings"])


@admin_router.get("", response_model=list[space_schemas.SpaceBookingOut])
def list_bookings(db: Session = Depends(get_db)):
    rows = (
        db.query(space_models.SpaceBooking)
        .order_by(space_models.SpaceBooking.date.desc(), space_models.SpaceBooking.id.desc())
        .all()
    )
    return [space_schemas.SpaceBookingOut.from_model(r) for r in rows]


@admin_router.post("", response_model=space_schemas.SpaceBookingOut, status_code=201)
def create_booking(payload: space_schemas.SpaceBookingCreate, db: Session = Depends(get_db)):
    booking = space_models.SpaceBooking(**payload.model_dump())
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return space_schemas.SpaceBookingOut.from_model(booking)


@admin_router.patch("/{booking_id}", response_model=space_schemas.SpaceBookingOut)
def update_booking(booking_id: int, payload: space_schemas.SpaceBookingUpdate, db: Session = Depends(get_db)):
    booking = db.get(space_models.SpaceBooking, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    for field, value in payload.model_dump().items():
        setattr(booking, field, value)
    db.commit()
    db.refresh(booking)
    return space_schemas.SpaceBookingOut.from_model(booking)


@admin_router.delete("/{booking_id}", status_code=204)
def delete_booking(booking_id: int, db: Session = Depends(get_db)):
    booking = db.get(space_models.SpaceBooking, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")
    db.delete(booking)
    db.commit()

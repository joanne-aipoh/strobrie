import os
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from .. import email_utils, paystack, pottery_models, pottery_schemas
from ..database import get_db

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")

# Session rules (from the flyer).
DAYS = {1, 4, 5}  # Tue, Fri, Sat  (Mon=0 … Sun=6)
TIMES = ["10:00", "12:00", "14:00"]
TIME_LABELS = {"10:00": "10:00 AM", "12:00": "12:00 PM", "14:00": "2:00 PM"}
PUBLIC_CAPACITY = 6
PRICE_PUBLIC = 15000
PRICE_PRIVATE = 20000
PRICE_GLAZE = 10000  # optional glaze-firing add-on, per seat/item (bisque is included)
WEEKS_AHEAD = 6

# Multi-week private courses. Sessions run on the same Tue/Fri/Sat schedule.
COURSES = {
    "4week": {"name": "Pottery Fundamentals", "weeks": 4, "sessions": 12, "price": 180000},
    "8week": {"name": "Extended Pottery Experience", "weeks": 8, "sessions": 24, "price": 350000},
}
COURSE_START_WEEKS_AHEAD = 10  # how far out a student may start a course

public_router = APIRouter(prefix="/api/pottery", tags=["pottery"])
# Staff-only; lives under /api/pos so nginx keeps it off the public hostnames.
admin_router = APIRouter(prefix="/api/pos/pottery", tags=["pottery-admin"])


def _upcoming_dates() -> list[date]:
    today = date.today()
    return [today + timedelta(days=i) for i in range(1, WEEKS_AHEAD * 7 + 1) if (today + timedelta(days=i)).weekday() in DAYS]


def _day_label(d: date) -> str:
    return f"{d.strftime('%a')} {d.day} {d.strftime('%b')}"


def _course_session_dates(start: date, sessions: int) -> list[date]:
    """The consecutive class days (Tue/Fri/Sat) a course runs, from start_date."""
    out: list[date] = []
    d = start
    while len(out) < sessions:
        if d.weekday() in DAYS:
            out.append(d)
        d += timedelta(days=1)
    return out


def _course_blocked(db: Session, d: date, t: str) -> bool:
    """True if a paid course occupies this slot (it reserves the whole slot)."""
    for c in db.query(pottery_models.PotteryCourse).filter_by(time_slot=t, paid=True).all():
        if d < c.start_date:
            continue
        if d in _course_session_dates(c.start_date, c.sessions):
            return True
    return False


def _slot_state(db: Session, d: date, t: str) -> dict:
    blocked = (
        db.query(pottery_models.PotteryBlock).filter_by(date=d, time_slot=t).first() is not None
    )
    course_blocked = _course_blocked(db, d, t)
    paid = db.query(pottery_models.PotteryBooking).filter_by(date=d, time_slot=t, paid=True).all()
    private = any(b.session_type == "private" for b in paid)
    public_seats = sum(b.seats for b in paid if b.session_type == "public")
    remaining = max(0, PUBLIC_CAPACITY - public_seats)
    open_ = (not blocked) and (not course_blocked) and (not private)
    return {
        "blocked": blocked,
        "private": private,
        "public_seats": public_seats,
        "public_remaining": remaining,
        "public_available": open_ and remaining > 0,
        "private_available": open_ and public_seats == 0,
    }


# --- public ---------------------------------------------------------------
@public_router.get("/availability", response_model=list[pottery_schemas.DayOut])
def availability(db: Session = Depends(get_db)):
    days = []
    for d in _upcoming_dates():
        slots = []
        any_open = False
        for t in TIMES:
            s = _slot_state(db, d, t)
            any_open = any_open or s["public_available"] or s["private_available"]
            slots.append(
                pottery_schemas.SlotOut(
                    time=t,
                    label=TIME_LABELS[t],
                    public_remaining=s["public_remaining"],
                    public_available=s["public_available"],
                    private_available=s["private_available"],
                )
            )
        if any_open:
            days.append(pottery_schemas.DayOut(date=d, label=_day_label(d), slots=slots))
    return days


@public_router.post("/book", response_model=pottery_schemas.CheckoutResponse, status_code=201)
def book(payload: pottery_schemas.BookRequest, db: Session = Depends(get_db)):
    d = payload.date
    if d.weekday() not in DAYS or payload.time_slot not in TIMES:
        raise HTTPException(status_code=400, detail="That isn't a pottery session slot.")
    if d <= date.today():
        raise HTTPException(status_code=400, detail="Please pick an upcoming date.")

    s = _slot_state(db, d, payload.time_slot)
    if s["blocked"]:
        raise HTTPException(status_code=409, detail="That slot isn't available.")

    if payload.session_type == "private":
        if not s["private_available"]:
            raise HTTPException(status_code=409, detail="That slot is already taken.")
        amount, seats = PRICE_PRIVATE, 1
    else:
        if payload.seats > s["public_remaining"]:
            raise HTTPException(status_code=409, detail=f"Only {s['public_remaining']} seat(s) left in that slot.")
        amount, seats = PRICE_PUBLIC * payload.seats, payload.seats

    # Optional glaze firing: +₦10,000 per seat (one glazed piece each).
    if payload.glaze:
        amount += PRICE_GLAZE * seats

    reference = f"strobrie-pottery-{uuid.uuid4().hex[:16]}"
    booking = pottery_models.PotteryBooking(
        date=d,
        time_slot=payload.time_slot,
        session_type=payload.session_type,
        seats=seats,
        customer_name=payload.customer_name.strip(),
        customer_email=payload.customer_email,
        customer_phone=payload.customer_phone.strip(),
        amount=amount,
        glaze=payload.glaze,
        paid=False,
        payment_reference=reference,
    )
    db.add(booking)
    db.commit()

    callback_url = payload.callback_url or f"{FRONTEND_URL}/pottery/confirmation"
    try:
        data = paystack.initialize_transaction(
            email=payload.customer_email, amount_naira=amount, reference=reference, callback_url=callback_url
        )
    except paystack.PaystackNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except paystack.PaystackError as e:
        raise HTTPException(status_code=502, detail=str(e))

    return pottery_schemas.CheckoutResponse(reference=reference, authorization_url=data["authorization_url"])


@public_router.get("/verify/{reference}", response_model=pottery_schemas.BookingOut)
def verify(reference: str, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    booking = (
        db.query(pottery_models.PotteryBooking).filter_by(payment_reference=reference).first()
    )
    if booking is None:
        raise HTTPException(status_code=404, detail="Booking not found.")
    if booking.paid:
        return booking
    try:
        data = paystack.verify_transaction(reference)
    except paystack.PaystackError as e:
        raise HTTPException(status_code=502, detail=str(e))
    if data.get("status") == "success":
        booking.paid = True
        db.commit()
        db.refresh(booking)
        # Confirmation email to the customer (best-effort, off the request).
        background_tasks.add_task(
            email_utils.send_pottery_confirmation,
            booking.customer_name,
            booking.customer_email,
            booking.date,
            booking.time_slot,
            booking.session_type,
            booking.seats,
            booking.amount,
        )
    return booking


@public_router.post("/private-request", status_code=201)
def private_request(payload: pottery_schemas.PrivateRequestCreate, db: Session = Depends(get_db)):
    req = pottery_models.PotteryRequest(
        customer_name=payload.customer_name.strip(),
        customer_email=payload.customer_email,
        customer_phone=payload.customer_phone.strip(),
        preferred=payload.preferred.strip(),
        message=(payload.message or "").strip() or None,
    )
    db.add(req)
    db.commit()
    return {"ok": True}


# --- courses (public) ------------------------------------------------------
@public_router.get("/courses", response_model=list[pottery_schemas.CourseInfoOut])
def course_info():
    return [
        pottery_schemas.CourseInfoOut(
            course_type=k, name=v["name"], weeks=v["weeks"], sessions=v["sessions"],
            price=v["price"], time_slots=TIMES,
        )
        for k, v in COURSES.items()
    ]


@public_router.post("/courses/book", response_model=pottery_schemas.CheckoutResponse, status_code=201)
def book_course(payload: pottery_schemas.CourseBookRequest, db: Session = Depends(get_db)):
    info = COURSES.get(payload.course_type)
    if not info or payload.time_slot not in TIMES:
        raise HTTPException(status_code=400, detail="That isn't a valid course or time.")
    start = payload.start_date
    if start.weekday() not in DAYS:
        raise HTTPException(status_code=400, detail="Start date must be a Tuesday, Friday or Saturday.")
    if start <= date.today():
        raise HTTPException(status_code=400, detail="Please pick an upcoming start date.")

    session_dates = _course_session_dates(start, info["sessions"])
    clashes = [d for d in session_dates if not _slot_state(db, d, payload.time_slot)["private_available"]]
    if clashes:
        shown = ", ".join(_day_label(d) for d in clashes[:4])
        more = "…" if len(clashes) > 4 else ""
        raise HTTPException(
            status_code=409,
            detail=f"Some dates at {TIME_LABELS[payload.time_slot]} are already booked ({shown}{more}). Try another time or start date.",
        )

    amount = info["price"]
    reference = f"strobrie-course-{uuid.uuid4().hex[:16]}"
    course = pottery_models.PotteryCourse(
        course_type=payload.course_type,
        weeks=info["weeks"],
        sessions=info["sessions"],
        time_slot=payload.time_slot,
        start_date=start,
        customer_name=payload.customer_name.strip(),
        customer_email=payload.customer_email,
        customer_phone=payload.customer_phone.strip(),
        amount=amount,
        paid=False,
        payment_reference=reference,
    )
    db.add(course)
    db.commit()

    callback_url = payload.callback_url or f"{FRONTEND_URL}/pottery/confirmation"
    try:
        data = paystack.initialize_transaction(
            email=payload.customer_email, amount_naira=amount, reference=reference, callback_url=callback_url
        )
    except paystack.PaystackNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except paystack.PaystackError as e:
        raise HTTPException(status_code=502, detail=str(e))
    return pottery_schemas.CheckoutResponse(reference=reference, authorization_url=data["authorization_url"])


@public_router.get("/courses/verify/{reference}", response_model=pottery_schemas.CourseOut)
def verify_course(reference: str, db: Session = Depends(get_db)):
    course = db.query(pottery_models.PotteryCourse).filter_by(payment_reference=reference).first()
    if course is None:
        raise HTTPException(status_code=404, detail="Course booking not found.")
    if course.paid:
        return course
    try:
        data = paystack.verify_transaction(reference)
    except paystack.PaystackError as e:
        raise HTTPException(status_code=502, detail=str(e))
    if data.get("status") == "success":
        course.paid = True
        db.commit()
        db.refresh(course)
    return course


# --- admin (Flow) ---------------------------------------------------------
@admin_router.get("/overview", response_model=list[pottery_schemas.AdminSlotOut])
def overview(db: Session = Depends(get_db)):
    out = []
    for d in _upcoming_dates():
        for t in TIMES:
            s = _slot_state(db, d, t)
            bookings = (
                db.query(pottery_models.PotteryBooking).filter_by(date=d, time_slot=t, paid=True).all()
            )
            out.append(
                pottery_schemas.AdminSlotOut(
                    date=d,
                    label=_day_label(d),
                    time=t,
                    time_label=TIME_LABELS[t],
                    blocked=s["blocked"],
                    public_seats=s["public_seats"],
                    private_booked=s["private"],
                    bookings=bookings,
                )
            )
    return out


@admin_router.post("/block")
def set_block(payload: pottery_schemas.BlockRequest, db: Session = Depends(get_db)):
    existing = (
        db.query(pottery_models.PotteryBlock)
        .filter_by(date=payload.date, time_slot=payload.time_slot)
        .first()
    )
    if payload.blocked and existing is None:
        db.add(pottery_models.PotteryBlock(date=payload.date, time_slot=payload.time_slot, reason=payload.reason))
        db.commit()
    elif not payload.blocked and existing is not None:
        db.delete(existing)
        db.commit()
    return {"ok": True}


@admin_router.get("/bookings", response_model=list[pottery_schemas.BookingOut])
def list_bookings(db: Session = Depends(get_db)):
    return (
        db.query(pottery_models.PotteryBooking)
        .filter_by(paid=True)
        .order_by(pottery_models.PotteryBooking.created_at.desc())
        .all()
    )


@admin_router.get("/courses", response_model=list[pottery_schemas.CourseOut])
def list_courses(db: Session = Depends(get_db)):
    return (
        db.query(pottery_models.PotteryCourse)
        .filter_by(paid=True)
        .order_by(pottery_models.PotteryCourse.start_date.desc())
        .all()
    )


@admin_router.post("/bookings", response_model=pottery_schemas.BookingOut, status_code=201)
def add_walkin_booking(payload: pottery_schemas.WalkinBookingCreate, db: Session = Depends(get_db)):
    """Staff record a pottery session that was booked and paid for in person."""
    if payload.time_slot not in TIMES:
        raise HTTPException(status_code=400, detail="Pick a valid time slot (10:00, 12:00 or 14:00).")
    # No weekday restriction here — a walk-in records something that already
    # happened, which may be on any date (incl. yesterday or a one-off session).

    state = _slot_state(db, payload.date, payload.time_slot)
    if payload.session_type == "private":
        if state["public_seats"] > 0 or state["private"]:
            raise HTTPException(status_code=400, detail="That slot already has bookings — a private session needs the whole slot.")
    else:
        if state["private"]:
            raise HTTPException(status_code=400, detail="That slot is taken by a private session.")
        if state["public_seats"] + payload.seats > PUBLIC_CAPACITY:
            raise HTTPException(
                status_code=400,
                detail=f"Only {PUBLIC_CAPACITY - state['public_seats']} of {PUBLIC_CAPACITY} seats left in that slot.",
            )

    booking = pottery_models.PotteryBooking(
        date=payload.date,
        time_slot=payload.time_slot,
        session_type=payload.session_type,
        seats=payload.seats,  # public: capacity-checked above; private: recorded group size
        customer_name=payload.customer_name,
        customer_email=payload.customer_email,
        customer_phone=payload.customer_phone,
        amount=payload.amount,
        glaze=payload.glaze,
        paid=True,
        payment_reference=f"walkin-{uuid.uuid4().hex[:16]}",
    )
    db.add(booking)
    db.commit()
    db.refresh(booking)
    return booking


@admin_router.patch("/bookings/{booking_id}/reschedule", response_model=pottery_schemas.BookingOut)
def reschedule_booking(
    booking_id: int,
    payload: pottery_schemas.RescheduleRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    b = db.get(pottery_models.PotteryBooking, booking_id)
    if b is None:
        raise HTTPException(status_code=404, detail="Booking not found")
    if payload.time_slot not in TIMES:
        raise HTTPException(status_code=400, detail="Pick a valid time slot (10:00, 12:00 or 14:00).")
    if payload.date.weekday() not in DAYS:
        raise HTTPException(status_code=400, detail="Pottery runs on Tue, Fri and Sat only.")

    # Capacity/conflict check against the *other* paid bookings in the target
    # slot — a booking can always move to the slot it's already in.
    others = (
        db.query(pottery_models.PotteryBooking)
        .filter_by(date=payload.date, time_slot=payload.time_slot, paid=True)
        .filter(pottery_models.PotteryBooking.id != booking_id)
        .all()
    )
    if b.session_type == "private":
        if others:
            raise HTTPException(status_code=400, detail="That slot already has a booking — a private session needs the whole slot.")
    else:
        if any(o.session_type == "private" for o in others):
            raise HTTPException(status_code=400, detail="That slot is taken by a private session.")
        seats_taken = sum(o.seats for o in others if o.session_type == "public")
        if seats_taken + b.seats > PUBLIC_CAPACITY:
            raise HTTPException(
                status_code=400,
                detail=f"Not enough room — that slot has {PUBLIC_CAPACITY - seats_taken} of {PUBLIC_CAPACITY} seats left.",
            )

    old_date, old_slot = b.date, b.time_slot
    changed = (old_date != payload.date) or (old_slot != payload.time_slot)
    b.date = payload.date
    b.time_slot = payload.time_slot
    db.commit()
    db.refresh(b)

    # Let the customer know the new time — only when it actually moved, and
    # in the background so a slow mail server doesn't hold up the response.
    if changed and b.customer_email:
        background_tasks.add_task(
            email_utils.send_pottery_reschedule,
            b.customer_name,
            b.customer_email,
            old_date,
            old_slot,
            b.date,
            b.time_slot,
            b.session_type,
            b.seats,
        )
    return b


@admin_router.delete("/bookings/{booking_id}", status_code=204)
def delete_booking(booking_id: int, db: Session = Depends(get_db)):
    b = db.get(pottery_models.PotteryBooking, booking_id)
    if b is None:
        raise HTTPException(status_code=404, detail="Booking not found")
    db.delete(b)
    db.commit()


@admin_router.patch("/bookings/{booking_id}/attendance", response_model=pottery_schemas.BookingOut)
def set_attendance(booking_id: int, payload: pottery_schemas.AttendanceUpdate, db: Session = Depends(get_db)):
    """Mark a session as show / no_show (or clear it). No-shows are left out of the teacher payout."""
    b = db.get(pottery_models.PotteryBooking, booking_id)
    if b is None:
        raise HTTPException(status_code=404, detail="Booking not found")
    b.attendance = payload.attendance
    db.commit()
    db.refresh(b)
    return b


@admin_router.post("/bookings/{booking_id}/notify-ready", response_model=pottery_schemas.BookingOut)
def notify_pots_ready(booking_id: int, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Email the customer that their pots are ready to collect, and record when."""
    b = db.get(pottery_models.PotteryBooking, booking_id)
    if b is None:
        raise HTTPException(status_code=404, detail="Booking not found")
    if not (b.customer_email or "").strip():
        raise HTTPException(status_code=400, detail="This booking has no email address.")
    background_tasks.add_task(email_utils.send_pottery_ready, b.customer_name, b.customer_email)
    b.pots_ready_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(b)
    return b


@admin_router.delete("/requests/{req_id}", status_code=204)
def delete_request(req_id: int, db: Session = Depends(get_db)):
    r = db.get(pottery_models.PotteryRequest, req_id)
    if r is None:
        raise HTTPException(status_code=404, detail="Request not found")
    db.delete(r)
    db.commit()


@admin_router.get("/requests", response_model=list[pottery_schemas.RequestOut])
def list_requests(db: Session = Depends(get_db)):
    return (
        db.query(pottery_models.PotteryRequest)
        .order_by(pottery_models.PotteryRequest.created_at.desc())
        .all()
    )


@admin_router.post("/requests/{req_id}/handled", response_model=pottery_schemas.RequestOut)
def mark_handled(req_id: int, db: Session = Depends(get_db)):
    req = db.get(pottery_models.PotteryRequest, req_id)
    if req is None:
        raise HTTPException(status_code=404, detail="Request not found.")
    req.status = "handled"
    db.commit()
    db.refresh(req)
    return req

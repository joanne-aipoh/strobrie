from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class PotteryBooking(Base):
    __tablename__ = "pottery_bookings"

    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date] = mapped_column(Date)
    time_slot: Mapped[str] = mapped_column(String(5))  # "10:00" | "12:00" | "14:00"
    session_type: Mapped[str] = mapped_column(String(10))  # "public" | "private"
    seats: Mapped[int] = mapped_column(Integer, default=1)  # public: people; private: always 1 slot
    customer_name: Mapped[str] = mapped_column(String(120))
    customer_email: Mapped[str] = mapped_column(String(255))
    customer_phone: Mapped[str] = mapped_column(String(30))
    amount: Mapped[int] = mapped_column(Integer)
    # Customer added the glaze-firing option (+₦10,000/item) — bisque is included.
    glaze: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    paid: Mapped[bool] = mapped_column(Boolean, default=False)
    payment_reference: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Set when staff email the customer that their pots are ready to collect.
    pots_ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Attendance: null (unmarked) | "show" | "no_show". No-shows are excluded
    # from the teacher payout (no class was delivered).
    attendance: Mapped[str | None] = mapped_column(String(10), nullable=True)


class PotteryCourse(Base):
    """A multi-week private course enrolment (4-week / 8-week). The individual
    session dates are computed from start_date + the Tue/Fri/Sat schedule, not
    stored. A paid course reserves its time slot (private) on each session date."""

    __tablename__ = "pottery_courses"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_type: Mapped[str] = mapped_column(String(10))  # "4week" | "8week"
    weeks: Mapped[int] = mapped_column(Integer)
    sessions: Mapped[int] = mapped_column(Integer)
    time_slot: Mapped[str] = mapped_column(String(5))  # "10:00" — same every session
    start_date: Mapped[date] = mapped_column(Date)
    customer_name: Mapped[str] = mapped_column(String(120))
    customer_email: Mapped[str] = mapped_column(String(255))
    customer_phone: Mapped[str] = mapped_column(String(30))
    amount: Mapped[int] = mapped_column(Integer)
    paid: Mapped[bool] = mapped_column(Boolean, default=False)
    payment_reference: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PotteryBlock(Base):
    """A slot staff have taken off the booker (e.g. the space has an event)."""

    __tablename__ = "pottery_blocks"

    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date] = mapped_column(Date)
    time_slot: Mapped[str] = mapped_column(String(5))
    reason: Mapped[str | None] = mapped_column(String(200), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PotteryRequest(Base):
    """A 'need a different time?' private-session request for staff to follow up."""

    __tablename__ = "pottery_requests"

    id: Mapped[int] = mapped_column(primary_key=True)
    customer_name: Mapped[str] = mapped_column(String(120))
    customer_email: Mapped[str] = mapped_column(String(255))
    customer_phone: Mapped[str] = mapped_column(String(30))
    preferred: Mapped[str] = mapped_column(String(200))  # free-text desired date/time
    message: Mapped[str | None] = mapped_column(Text, default=None)
    status: Mapped[str] = mapped_column(String(20), default="new")  # new | handled
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class SpaceBooking(Base):
    """A confirmed space/event booking ledger — the 'Strobrie Events' sheet.

    Separate from BookingRequest (the public space-rental *inquiry* funnel):
    this is the staff-maintained record of actual booked events and their money
    (fee, deposit paid, balance, paid/pending), logistics and HFIA approval.
    """

    __tablename__ = "space_bookings"

    id: Mapped[int] = mapped_column(primary_key=True)
    date: Mapped[date] = mapped_column(Date)
    client_name: Mapped[str] = mapped_column(String(160), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    event_type: Mapped[str] = mapped_column(String(120), default="")
    space: Mapped[str] = mapped_column(String(60), default="")  # Front lawn | Indoor space | Green Patio | Other
    hfia_approved: Mapped[str] = mapped_column(String(12), default="na")  # na | pending | approved
    guest_count: Mapped[int | None] = mapped_column(Integer, default=None)
    start_time: Mapped[str | None] = mapped_column(String(5), default=None)  # "13:00"
    end_time: Mapped[str | None] = mapped_column(String(5), default=None)
    space_fee: Mapped[int] = mapped_column(Integer, default=0)
    deposit_paid: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="inquired")  # inquired | invoice_sent | deposited | paid | free
    notes: Mapped[str | None] = mapped_column(Text, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

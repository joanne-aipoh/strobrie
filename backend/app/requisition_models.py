from datetime import date, datetime

from sqlalchemy import Date, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class Requisition(Base):
    """An OPEX purchase requisition — modelled on the 'Strobrie OPEX Requisition'
    sheet. Each row tracks a purchase and its payment status, matching the
    sheet's Payment Status column.

    status: not_paid / pending / debit_pending / paid.
    """

    __tablename__ = "requisitions"

    id: Mapped[int] = mapped_column(primary_key=True)  # doubles as the ERF No
    date: Mapped[date] = mapped_column(Date)  # date raised / needed
    requested_by: Mapped[str] = mapped_column(String(80), default="")  # dept/person
    vendor_name: Mapped[str] = mapped_column(String(160), default="")
    description: Mapped[str] = mapped_column(Text, default="")
    unit_price: Mapped[int] = mapped_column(Integer, default=0)
    units: Mapped[int] = mapped_column(Integer, default=1)
    total_price: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="not_paid")
    paid_from: Mapped[str] = mapped_column(String(40), default="")  # bank, set at payment
    paid_date: Mapped[date | None] = mapped_column(Date, default=None)
    notes: Mapped[str | None] = mapped_column(Text, default=None)
    # If raised from a Shopping List, which list (tuesday/thursday/vendor key) —
    # lets that list stay linked so edits can update this requisition in place.
    source_list: Mapped[str | None] = mapped_column(String(16), default=None)
    raised_by_staff_id: Mapped[int | None] = mapped_column(Integer, default=None)
    approved_by_staff_id: Mapped[int | None] = mapped_column(Integer, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)

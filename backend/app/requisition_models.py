from datetime import date, datetime

from sqlalchemy import Date, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class Requisition(Base):
    """An OPEX purchase requisition — modelled on the 'Strobrie OPEX Requisition'
    sheet, with an approval step: staff raise a request, a manager approves (or
    declines), then it's marked paid with the bank it was paid from.

    status: pending (raised, awaiting approval) -> approved -> debit_pending ->
    paid, or declined.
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
    raised_by_staff_id: Mapped[int | None] = mapped_column(Integer, default=None)
    approved_by_staff_id: Mapped[int | None] = mapped_column(Integer, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)

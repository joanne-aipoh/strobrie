from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class CashMovement(Base):
    """A manual movement of physical cash in/out of the till drawer.

    Cash *coming in* from sales is derived from the sales table (payment
    method = Cash), so it isn't stored here. This table records the manual
    adjustments: money taken out (tips, bank deposits, purchases) and money
    added, plus periodic "opening" counts that re-anchor the running balance.

    kind: "opening" (a counted baseline), "in" (cash added), "out" (cash removed).
    category (for "out"): Tip / Bank deposit / Purchase or payment / Other.
    amount is always a positive number of naira.
    """

    __tablename__ = "cash_movements"

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))  # opening / in / out
    category: Mapped[str] = mapped_column(String(40), default="")
    amount: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str | None] = mapped_column(Text, default=None)
    staff_id: Mapped[int | None] = mapped_column(Integer, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

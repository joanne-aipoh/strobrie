from datetime import datetime

from sqlalchemy import Boolean, DateTime, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class MarketItem(Base):
    """A thing the café regularly buys at market — the master shopping catalog.

    Each item carries its usual unit price and a status staff flip between
    "in_stock" and "needed". Items marked "needed" appear on that day's market
    list (Tuesday or Thursday — the café's two market days). qty is how many
    units to buy on the run (can be fractional, e.g. 0.5).
    """

    __tablename__ = "market_items"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    unit: Mapped[str] = mapped_column(String(30), default="")
    category: Mapped[str] = mapped_column(String(40), default="")
    price: Mapped[int] = mapped_column(Integer, default=0)  # usual unit price, naira
    status: Mapped[str] = mapped_column(String(10), default="in_stock")  # in_stock | needed
    market_day: Mapped[str] = mapped_column(String(10), default="general")  # general | farmfrost | rosla | ejor
    qty: Mapped[float] = mapped_column(Float, default=1)  # units to buy when needed
    # Legacy "already paid" flag (from the old two-day carry-over). No longer set
    # by the UI now that the market list is a single "general" list.
    paid: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

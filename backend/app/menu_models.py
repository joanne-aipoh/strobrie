from datetime import datetime

from sqlalchemy import JSON, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.sql import func

from .database import Base


class MenuPick(Base):
    """Saved state for the Menu Sorter tool (Flow → Menu sorter page).

    The sorter keeps the café's consolidated-menu working choices (keep / maybe /
    drop, price pick, section assignment, merges, renamed sections) as a set of
    documents keyed by "section" — mirroring the standalone tool's own store.
    Each row's ``data`` is a map of itemId → fields. One row per section id
    (e.g. "pancakes", or the special "_sec" / "_titles" meta rows).
    """

    __tablename__ = "menu_picks"

    section: Mapped[str] = mapped_column(String(64), primary_key=True)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

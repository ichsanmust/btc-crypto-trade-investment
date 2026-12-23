from decimal import Decimal

from sqlalchemy import BigInteger, Double, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from bti.db import Base


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class BotState(Base):
    """Key/value state (e.g. which Cycle alerts were already sent)."""
    __tablename__ = "bot_state"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("username"),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64))
    password_hash: Mapped[str] = mapped_column(String(255))
    failed_count: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_failed_ts: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # failures decay after LOCK_SECONDS


class UserSession(Base):
    __tablename__ = "user_sessions"
    token: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(Integer, index=True)
    created_ts: Mapped[int] = mapped_column(BigInteger)
    expires_ts: Mapped[int] = mapped_column(BigInteger)


class MarketCandle(Base):
    """Spot Binance BTCUSDT candles for the Cycle page (info only)."""
    __tablename__ = "market_candles"
    interval: Mapped[str] = mapped_column(String(4), primary_key=True)  # 1w|1d|4h|1h
    time: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=False)  # open, unix s UTC
    open: Mapped[float] = mapped_column(Double)
    high: Mapped[float] = mapped_column(Double)
    low: Mapped[float] = mapped_column(Double)
    close: Mapped[float] = mapped_column(Double)
    volume: Mapped[float] = mapped_column(Double)


class SpotTransaction(Base):
    """Manual BTC spot buy/sell on Indodax (BTCIDR), in IDR. Info only: the app never places orders."""
    __tablename__ = "spot_transactions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    side: Mapped[str] = mapped_column(String(4))  # BUY | SELL
    executed_ts: Mapped[int] = mapped_column(BigInteger, index=True)  # unix s UTC
    price_idr: Mapped[Decimal] = mapped_column(Numeric(24, 4))
    quantity: Mapped[Decimal] = mapped_column(Numeric(24, 10))  # BTC
    total_idr: Mapped[Decimal] = mapped_column(Numeric(24, 2))
    fee_idr: Mapped[Decimal] = mapped_column(Numeric(20, 2), default=Decimal("0"))
    exchange: Mapped[str] = mapped_column(String(32), default="INDODAX")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    pair_buy_ids: Mapped[str | None] = mapped_column(String(255), nullable=True)  # SELL only: "12,9" = BUY ids sold
    target_idr: Mapped[Decimal | None] = mapped_column(Numeric(24, 4), nullable=True)  # BUY only: sell target per BTC
    target_hit_ts: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # Telegram alert sent for this target
    plan_level_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # BUY only: DCA plan level it fills
    created_ts: Mapped[int] = mapped_column(BigInteger)
    updated_ts: Mapped[int] = mapped_column(BigInteger)


class SpotPlanLevel(Base):
    """One price level of the DCA plan. The funds and the start date are in bot_state (spot_plan)."""
    __tablename__ = "spot_plan_levels"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    price_idr: Mapped[Decimal] = mapped_column(Numeric(24, 4))
    amount_idr: Mapped[Decimal] = mapped_column(Numeric(24, 2))
    hit_ts: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # Telegram alert sent for this price

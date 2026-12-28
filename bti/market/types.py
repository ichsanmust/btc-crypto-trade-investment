from dataclasses import dataclass


@dataclass(frozen=True)
class Candle:
    time: int  # waktu buka, unix detik UTC
    open: float
    high: float
    low: float
    close: float
    volume: float

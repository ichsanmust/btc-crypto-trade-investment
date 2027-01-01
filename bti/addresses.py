"""The Binance and Indodax addresses in use. They come from Setting, so a blocked domain can be replaced without a
restart: the data clients ask for the address at each request."""
from bti.settings_store import AppSettings


class Addresses:
    def __init__(self, settings: AppSettings | None = None):
        self.apply(settings or AppSettings())

    def apply(self, settings: AppSettings) -> None:
        self._binance, self._indodax = settings.binance_base_url, settings.indodax_base_url

    def binance(self) -> str:
        return self._binance

    def indodax(self) -> str:
        return self._indodax

from __future__ import annotations

from abc import ABC, abstractmethod

from models.site_config import SiteConfig


class BaseConfigGenerator(ABC):
    vendor_name: str

    @abstractmethod
    def generate(self, site: SiteConfig) -> str:
        raise NotImplementedError
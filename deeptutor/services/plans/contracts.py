"""Strict management input and public point snapshots."""

from __future__ import annotations

import re
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt

PRICE_PATTERN = r"^[0-9]+(?:\.[0-9]{1,2})?$"


def validate_cash_price(value: str | None) -> str | None:
    if value is not None and (
        not isinstance(value, str) or re.fullmatch(PRICE_PATTERN, value) is None
    ):
        raise ValueError(
            "A CNY price must be a nonnegative decimal string with at most 2 decimal places"
        )
    return value


class PlanContract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModelIdentity(PlanContract):
    profile_id: str = Field(min_length=1, max_length=128)
    model_id: str = Field(min_length=1, max_length=128)


class PricingReference(PlanContract):
    price_version: str = Field(min_length=1, max_length=128)
    conversion_version: str = Field(min_length=1, max_length=128)
    expected_price_revision: StrictInt = Field(ge=0)
    expected_conversion_revision: StrictInt = Field(ge=0)
    rate_preview_digest: str = Field(min_length=1, max_length=128)


class PricePreview(PlanContract):
    base_price_version: str | None = None
    expected_revision: StrictInt | None = None
    document: Annotated[str, Field(strict=True)]


class PriceSave(PricePreview):
    operation_id: str = Field(min_length=1, max_length=128)
    preview_digest: str = Field(min_length=1, max_length=128)
    save_as: Literal["draft", "ready"]


class ConversionSave(PlanContract):
    operation_id: str = Field(min_length=1, max_length=128)
    base_conversion_version: str | None = None
    expected_revision: StrictInt | None = None
    points_per_cny: Annotated[str, Field(strict=True, pattern=r"^[0-9]{1,18}$")]


class RatesPreview(PlanContract):
    price_version: str = Field(min_length=1, max_length=128)
    conversion_version: str = Field(min_length=1, max_length=128)
    expected_price_revision: StrictInt = Field(ge=0)
    expected_conversion_revision: StrictInt = Field(ge=0)
    models: list[ModelIdentity]


class TemplateSave(PlanContract):
    operation_id: str = Field(min_length=1, max_length=128)
    template_id: str | None = None
    expected_revision: StrictInt | None = None
    kind: Literal["plan", "addon"]
    name: str = Field(min_length=1, max_length=200)
    enabled: StrictBool = True
    level: StrictInt | None = None
    total_points: str | None = None
    weekly_points: str | None = None
    duration_days: StrictInt | None = None
    grant_points: str | None = None
    models: list[ModelIdentity] = Field(default_factory=list)
    pricing_ref: PricingReference | None = None
    price: Annotated[str, Field(strict=True, pattern=PRICE_PATTERN)] | None = None
    currency: Literal["CNY"] = "CNY"


class ActionPreview(PlanContract):
    action: Literal["activate", "upgrade", "addon"]
    account_id: str = Field(min_length=1, max_length=128)
    template_id: str = Field(min_length=1, max_length=128)
    version: StrictInt = Field(gt=0)


class PlanAction(ActionPreview):
    operation_id: str = Field(min_length=1, max_length=128)
    source_note: str = Field(min_length=1, max_length=2000)
    period_id: str | None = None
    expected_revision: StrictInt | None = None


class PointPool(PlanContract):
    issued_units: str
    consumed_units: str
    reserved_units: str
    expired_units: str
    available_units: str
    pending_units: str


class WeekSnapshot(PlanContract):
    index: int
    started_at: str
    expires_at: str
    limit_units: str
    consumed_units: str
    reserved_units: str
    remaining_units: str
    pending_units: str


class AddonSnapshot(PointPool):
    grant_id: str
    template_id: str
    version: int
    name: str
    granted_at: str
    expires_at: str


class PublicModelRate(PlanContract):
    profile_id: str
    model_id: str
    label: str
    rates_units: dict[str, str]


class PublicPlan(PlanContract):
    template_id: str
    version: int
    name: str
    level: int
    total_units: str
    weekly_units: str
    duration_days: int
    models: list[PublicModelRate]


class PlanSnapshot(PlanContract):
    account_id: str
    updated_at: str
    status: Literal["active", "expired", "none"]
    period_id: str | None
    entitlement_revision: int | None
    plan: PublicPlan | None
    started_at: str | None
    expires_at: str | None
    next_reset_at: str | None
    base: PointPool
    week: WeekSnapshot | None
    addons: list[AddonSnapshot]
    totals: dict[str, str]


class OperationResult(PlanContract):
    operation_id: str
    status: Literal["complete", "unknown"]
    result: dict[str, Any] | None
    partial_result: dict[str, Any] | None = None


class PendingResolve(PlanContract):
    """管理员人工处理单条挂起尝试：只有两种动作，必须填原因。"""

    action: Literal["charge_upper_bound", "release"]
    reason: str = Field(min_length=1, max_length=2000)


class MeterRestore(PlanContract):
    meter_id: str = Field(min_length=1, max_length=512)
    reason: str = Field(min_length=1, max_length=2000)

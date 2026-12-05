"""Pydantic schemas for CashPilot.

Note for frontend consumers: Pydantic v2 serializes Python ``Decimal`` fields
as JSON strings (for example ``"15000.0000"``) to preserve financial precision.
"""

import datetime as dt
import uuid
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


# ---------------------------------------------------------------------------
# Phase 1: Auth, Business, and Master Data
# ---------------------------------------------------------------------------


class UserRegister(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@"):
            raise ValueError("Invalid email address")
        return cleaned

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank")
        return cleaned


class UserLogin(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    name: str
    created_at: dt.datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserOut


class RegistrationCodeResponse(BaseModel):
    email: str
    message: str


class EmailRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        cleaned = value.strip().lower()
        if "@" not in cleaned or cleaned.startswith("@") or cleaned.endswith("@"):
            raise ValueError("Invalid email address")
        return cleaned


class EmailCodeRequest(EmailRequest):
    code: str = Field(pattern=r"^\d{6}$")


class PasswordResetConfirm(EmailCodeRequest):
    new_password: str = Field(min_length=8, max_length=128)


class GoogleSignInRequest(BaseModel):
    credential: str = Field(min_length=1, max_length=8192)


class MessageResponse(BaseModel):
    message: str


class BusinessCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    vertical: Literal["grocery", "service", "other"] = "grocery"
    currency: str = Field(default="USD", min_length=1, max_length=12)
    min_cash_reserve: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0"))
    slow_stock_days_threshold: int = Field(default=45, ge=1, le=365)


class BusinessOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    owner_id: uuid.UUID
    name: str
    vertical: str
    currency: str
    min_cash_reserve: Decimal
    slow_stock_days_threshold: int
    created_at: dt.datetime


class StarterCatalogResponse(BaseModel):
    customers_added: int
    suppliers_added: int
    products_added: int


class CustomerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(default=None, max_length=50)

    @field_validator("name")
    @classmethod
    def normalize_customer_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or not any(character.isalpha() for character in cleaned):
            raise ValueError("Customer name must contain at least one letter")
        return cleaned

    @field_validator("phone")
    @classmethod
    def normalize_customer_phone(cls, value: str | None) -> str | None:
        cleaned = value.strip() if value else ""
        return cleaned or None


class CustomerUpdate(CustomerCreate):
    pass


class CustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    name: str
    phone: str | None


class SupplierCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    phone: str | None = Field(default=None, max_length=50)

    @field_validator("name")
    @classmethod
    def normalize_supplier_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned or not any(character.isalpha() for character in cleaned):
            raise ValueError("Supplier name must contain at least one letter")
        return cleaned

    @field_validator("phone")
    @classmethod
    def normalize_supplier_phone(cls, value: str | None) -> str | None:
        cleaned = value.strip() if value else ""
        return cleaned or None


class SupplierUpdate(SupplierCreate):
    pass


class SupplierOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    name: str
    phone: str | None


class ProductCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    sku: str = Field(min_length=1, max_length=64)
    kind: Literal["goods", "service"] = "goods"
    unit: str = Field(default="pcs", min_length=1, max_length=32)
    track_inventory: bool = True
    reorder_level: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0"))
    sale_price: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0"))
    avg_cost: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0"))
    expiry_date: dt.date | None = None

    @field_validator("name", "sku", "unit")
    @classmethod
    def normalize_product_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Product name, SKU, and unit must not be blank")
        return cleaned

    @field_validator("name")
    @classmethod
    def product_name_contains_letter(cls, value: str) -> str:
        if not any(character.isalpha() for character in value):
            raise ValueError("Product name must contain at least one letter")
        return value


class ProductWithInitialStockCreate(BaseModel):
    notes: str | None = Field(default=None, max_length=2000)
    product: ProductCreate
    qty: Decimal = Field(gt=Decimal("0"))
    unit_cost: Decimal = Field(ge=Decimal("0"))
    date: dt.date | None = None
    due_date: dt.date | None = None
    record_as_purchase: bool = False
    discount: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    supplier_id: uuid.UUID | None = None
    paid_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def validate_purchase_fields(self) -> "ProductWithInitialStockCreate":
        if self.supplier_id is not None and not self.record_as_purchase:
            raise ValueError("supplier_id requires record_as_purchase")
        if self.record_as_purchase and self.paid_amount is None:
            raise ValueError("paid_amount is required when the initial stock is recorded as a purchase")
        return self


class ProductUpdate(ProductCreate):
    pass


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    name: str
    sku: str
    kind: str
    unit: str
    track_inventory: bool
    reorder_level: Decimal
    sale_price: Decimal
    avg_cost: Decimal
    expiry_date: dt.date | None


# ---------------------------------------------------------------------------
# Phase 2: Ledger (Transactions, Payments, Returns, Opening Balances)
# ---------------------------------------------------------------------------


class TransactionItemCreate(BaseModel):
    product_id: uuid.UUID | None = None
    qty: Decimal = Field(gt=Decimal("0"))
    unit_price: Decimal | None = Field(default=None, ge=Decimal("0"))


class TransactionItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID | None
    qty: Decimal
    unit_price: Decimal
    unit_cost_snapshot: Decimal


class TransactionCreate(BaseModel):
    type: Literal["sale", "purchase", "expense", "sale_return", "purchase_return"]
    original_transaction_id: uuid.UUID | None = None
    customer_id: uuid.UUID | None = None
    supplier_id: uuid.UUID | None = None
    date: dt.date
    due_date: dt.date | None = None
    discount: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0"))
    paid_amount: Decimal = Field(default=Decimal("0.0000"), ge=Decimal("0"))
    expense_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    idempotency_key: str | None = Field(default=None, min_length=1, max_length=128)
    notes: str | None = Field(default=None, max_length=2000)
    items: list[TransactionItemCreate] = Field(default_factory=list)


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    type: str
    original_transaction_id: uuid.UUID | None
    customer_id: uuid.UUID | None
    supplier_id: uuid.UUID | None
    date: dt.date
    due_date: dt.date | None
    total: Decimal
    discount: Decimal
    status: str
    idempotency_key: str | None
    notes: str | None
    created_at: dt.datetime
    amount_paid: Decimal
    returns_total: Decimal
    balance_due: Decimal
    items: list[TransactionItemOut]


class VoiceCommandItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_name: str | None = None
    qty: Decimal | None = Field(default=None, gt=Decimal("0"))
    unit_price: Decimal | None = Field(default=None, ge=Decimal("0"))
    unit_cost: Decimal | None = Field(default=None, ge=Decimal("0"))

    @field_validator("product_name", mode="before")
    @classmethod
    def normalize_voice_product_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class VoiceCommandDraft(BaseModel):
    notes: str | None = Field(default=None, max_length=2000)
    no_opening_stock: bool | None = None
    model_config = ConfigDict(extra="forbid")

    action: Literal["create", "delete", "unknown"] = "unknown"
    entity: Literal["product", "customer", "supplier", "transaction", "stock", "unknown"] = "unknown"
    name: str | None = None
    target_name: str | None = None
    party_name: str | None = None
    phone: str | None = None
    sku: str | None = None
    product_kind: Literal["goods", "service"] | None = None
    unit: str | None = None
    track_inventory: bool | None = None
    reorder_level: Decimal | None = Field(default=None, ge=Decimal("0"))
    sale_price: Decimal | None = Field(default=None, ge=Decimal("0"))
    avg_cost: Decimal | None = Field(default=None, ge=Decimal("0"))
    transaction_type: Literal[
        "sale", "purchase", "expense", "sale_return", "purchase_return", "unknown"
    ] = "unknown"
    date: dt.date | None = None
    due_date: dt.date | None = None
    discount: Decimal | None = Field(default=None, ge=Decimal("0"))
    paid_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    expense_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    target_date: dt.date | None = None
    target_amount: Decimal | None = Field(default=None, ge=Decimal("0"))
    items: list[VoiceCommandItem] = Field(default_factory=list)

    @field_validator("name", "target_name", "party_name", "phone", "sku", "unit", mode="before")
    @classmethod
    def normalize_voice_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class VoiceCommandParseRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    language: Literal["en", "bn"] = "en"
    today: dt.date = Field(default_factory=dt.date.today)
    draft: VoiceCommandDraft | None = None
    pending_field: str | None = Field(default=None, max_length=60)

    @field_validator("message")
    @classmethod
    def normalize_voice_message(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Command must not be blank")
        return cleaned


class VoiceCommandParseResponse(BaseModel):
    draft: VoiceCommandDraft
    missing_fields: list[str]


class PaymentCreate(BaseModel):
    amount: Decimal = Field(gt=Decimal("0"))
    date: dt.date
    idempotency_key: str = Field(min_length=1, max_length=128)
    note: str | None = Field(default=None, max_length=500)


class CashMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    date: dt.date
    signed_amount: Decimal
    kind: str
    transaction_id: uuid.UUID | None
    idempotency_key: str | None
    note: str | None
    created_at: dt.datetime


class OpeningCashCreate(BaseModel):
    amount: Decimal = Field(ge=Decimal("0"))
    date: dt.date
    note: str | None = Field(default="Opening cash", max_length=500)


class OpeningStockCreate(BaseModel):
    product_id: uuid.UUID
    qty: Decimal = Field(gt=Decimal("0"))
    unit_cost: Decimal = Field(ge=Decimal("0"))
    date: dt.date | None = None
    note: str | None = Field(default="Opening stock", max_length=500)


class InventoryMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    business_id: uuid.UUID
    product_id: uuid.UUID
    date: dt.date
    qty_delta: Decimal
    unit_cost: Decimal
    type: str
    transaction_id: uuid.UUID | None
    created_at: dt.datetime


# ---------------------------------------------------------------------------
# Phase 4: Finance Engine Reports (Inventory, Profitability, Coverage)
# ---------------------------------------------------------------------------


class InventoryItemOut(BaseModel):
    product_id: uuid.UUID
    name: str
    sku: str
    unit: str
    track_inventory: bool
    on_hand_qty: Decimal
    avg_cost: Decimal
    stock_value: Decimal
    sale_price: Decimal
    reorder_level: Decimal
    units_sold_window: Decimal
    daily_velocity: Decimal
    days_of_stock: Decimal | None
    slow_stock: bool
    low_stock: bool
    first_received_date: dt.date | None


class InventoryResponse(BaseModel):
    currency: str
    as_of: dt.date
    velocity_window_days: int
    slow_stock_days_threshold: int
    total_stock_value: Decimal
    slow_stock_value_flagged: Decimal
    slow_stock_pct_of_inventory: Decimal
    items: list[InventoryItemOut]


class ProductMarginOut(BaseModel):
    product_id: uuid.UUID
    name: str
    sku: str
    qty_sold: Decimal
    net_sales: Decimal
    cogs: Decimal
    gross_profit: Decimal
    gross_margin_pct: Decimal


class ProfitabilityResponse(BaseModel):
    currency: str
    as_of: dt.date
    period_days: int
    gross_sales: Decimal
    discounts: Decimal
    returns: Decimal
    net_sales: Decimal
    cogs: Decimal
    gross_profit: Decimal
    gross_margin_pct: Decimal
    expenses: Decimal
    net_operating_profit: Decimal
    products: list[ProductMarginOut]


# ---------------------------------------------------------------------------
# Frozen Response Contracts for Parallel Frontend / Later Phases
# (Decimal fields serialize as strings in JSON.)
# ---------------------------------------------------------------------------


class ForecastDayOut(BaseModel):
    date: dt.date
    opening_cash: Decimal
    confirmed_inflows: Decimal
    expected_inflows: Decimal
    estimated_inflows: Decimal
    confirmed_outflows: Decimal
    expected_outflows: Decimal
    estimated_outflows: Decimal
    closing_cash: Decimal
    below_reserve: bool


class CashGapCauseOut(BaseModel):
    kind: Literal["outflow", "overdue_receivable"]
    label: str
    amount: Decimal
    due_on: dt.date | None = None
    record_id: uuid.UUID | None = None


class ForecastResponse(BaseModel):
    currency: str
    as_of: dt.date
    horizon_days: Literal[7, 14, 30]
    limited_data: bool
    history_days: int
    min_cash_reserve: Decimal
    lowest_cash_amount: Decimal
    lowest_cash_date: dt.date
    estimated_cash_gap_vs_reserve: Decimal
    estimated_cash_gap_vs_zero: Decimal
    gap_start_date: dt.date | None = None
    unlockable_slow_stock_value: Decimal
    assumptions_note: str
    causes: list[CashGapCauseOut]
    daily: list[ForecastDayOut]


class ReadinessDimensionOut(BaseModel):
    key: str
    label: str
    status: Literal["green", "amber", "red"]
    summary: str
    evidence: dict[str, str]
    improvement_action: str


class ReadinessResponse(BaseModel):
    currency: str
    overall_status: Literal["green", "amber", "red"]
    disclaimer: str = (
        "Transparent financial-readiness profile for decision support only; "
        "not a credit score or lending decision."
    )
    dimensions: list[ReadinessDimensionOut]


# RecommendationOut & ScenarioRequest are defined in the Scenario / Recommendation section below.


class AlertReason(BaseModel):
    code: str
    severity: Literal["critical", "watch"]
    evidence: dict[str, str]


class BusinessAlert(BaseModel):
    status: Literal["critical", "watch", "healthy", "insufficient_data"]
    as_of: dt.date
    limited_data: bool
    reasons: list[AlertReason]


class AlertEmailPreference(BaseModel):
    enabled: bool


class DashboardResponse(BaseModel):
    business_alert: BusinessAlert
    currency: str
    period_days: int = 30
    cash_on_hand: Decimal
    min_cash_reserve: Decimal
    customers_owe: Decimal
    overdue_receivables: Decimal
    we_owe_suppliers: Decimal
    total_stock_value: Decimal
    slow_stock_value_flagged: Decimal
    slow_stock_pct_of_inventory: Decimal
    estimated_cash_gap_vs_reserve: Decimal
    estimated_cash_gap_vs_zero: Decimal
    gap_date: dt.date | None = None
    incomplete_data: bool
    readiness_summary: ReadinessResponse
    recommendations: list[RecommendationOut]


class ScenarioRequest(BaseModel):
    type: Literal["collect_dues", "delay_payment", "reorder_less", "planned_purchase"]
    horizon_days: Literal[7, 14, 30] = 14
    collect_pct: Decimal | None = Field(default=None, gt=Decimal("0"), le=Decimal("100"))
    delay_days: int | None = Field(default=None, ge=1, le=30)
    transaction_id: uuid.UUID | None = None
    scheduled_event_id: uuid.UUID | None = None
    reorder_reduction_pct: Decimal | None = Field(
        default=None, gt=Decimal("0"), le=Decimal("100")
    )
    planned_purchase_amount: Decimal | None = Field(default=None, gt=Decimal("0"))
    planned_purchase_date: dt.date | None = None

    @model_validator(mode="after")
    def validate_delay_within_horizon(self) -> ScenarioRequest:
        if self.delay_days is not None and self.delay_days > self.horizon_days:
            raise ValueError(f"delay_days ({self.delay_days}) must be <= horizon_days ({self.horizon_days})")
        return self


class ScenarioImpactOut(BaseModel):
    cash_impact: Decimal
    gap_reduction_vs_reserve: Decimal
    breach_days_change: int
    trapped_internal_capital: Decimal
    moved_beyond_horizon: bool = False
    affordable_above_reserve: bool | None = None
    assumption_note: str
    affordability_note: str | None = None


class ScenarioResponse(BaseModel):
    currency: str
    scenario_type: str
    baseline: ForecastResponse
    simulated: ForecastResponse
    impact: ScenarioImpactOut


class ScenarioOptionItemOut(BaseModel):
    id: uuid.UUID
    kind: Literal["receivable", "payable", "scheduled_reorder"]
    label: str
    party_name: str
    amount: Decimal
    due_on: dt.date | None


class ScenarioOptionsResponse(BaseModel):
    currency: str
    as_of: dt.date
    receivables: list[ScenarioOptionItemOut]
    payables: list[ScenarioOptionItemOut]
    reorders: list[ScenarioOptionItemOut]


class RecommendationOut(BaseModel):
    id: str
    priority: int
    code: str
    title: str
    issue: str
    evidence: str
    suggested_action: str
    estimated_impact: str
    limitations: str
    suggested_scenario: ScenarioRequest | None = None


class RecommendationsResponse(BaseModel):
    currency: str
    as_of: dt.date
    incomplete_data: bool
    limited_data: bool
    recommendations: list[RecommendationOut]


# ---------------------------------------------------------------------------
# Phase 7: AI Advisor
# ---------------------------------------------------------------------------


class AdvisorAskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    language: Literal["en", "bn"] = "en"

    @field_validator("question")
    @classmethod
    def strip_question(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Question cannot be blank")
        return cleaned


class AdvisorFigureOut(BaseModel):
    label: str
    value: Decimal
    unit: str
    tool: str
    field: str


class AdvisorToolCallOut(BaseModel):
    tool: str
    args: dict[str, object]
    summary: str


class AdvisorTableRowOut(BaseModel):
    name: str
    qty_label: str
    value: Decimal
    unit: str
    status: str | None = None


class AdvisorChartPointOut(BaseModel):
    date: str
    baseline: Decimal
    simulated: Decimal | None = None
    reserve: Decimal


class AdvisorAskResponse(BaseModel):
    summary: str
    headline: str | None = None
    status_label: str | None = None
    status_tone: Literal["green", "amber", "red", "neutral"] | None = None
    figures: list[AdvisorFigureOut]
    table_rows: list[AdvisorTableRowOut] = Field(default_factory=list)
    chart_series: list[AdvisorChartPointOut] = Field(default_factory=list)
    suggested_scenario: ScenarioRequest | None = None
    evidence: list[str]
    assumptions: list[str]
    limitations: list[str]
    tools_called: list[AdvisorToolCallOut]
    number_check_passed: bool
    fallback_used: bool
    off_topic: bool = False
    has_limited_data: bool = False
    log_id: uuid.UUID


class AdvisorLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    question: str
    answer: str
    tools_called: list[dict[str, object]]
    created_at: dt.datetime


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    vertical: Literal["grocery", "service", "other"] | None = None
    currency: str | None = Field(default=None, min_length=1, max_length=12)
    min_cash_reserve: Decimal | None = Field(default=None, ge=Decimal("0"))
    slow_stock_days_threshold: int | None = Field(default=None, ge=1, le=365)


class PartyBalanceOut(BaseModel):
    id: uuid.UUID
    kind: Literal["customer", "supplier"]
    name: str
    phone: str | None
    balance_due: Decimal
    overdue_amount: Decimal
    earliest_due_date: dt.date | None


class PartiesBalanceResponse(BaseModel):
    currency: str
    as_of: dt.date
    customers: list[PartyBalanceOut]
    suppliers: list[PartyBalanceOut]

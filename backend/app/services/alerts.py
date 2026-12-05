"""Evaluate business alerts independently of the dashboard chart period."""

import datetime as dt
import uuid
from decimal import Decimal

from sqlalchemy.orm import Session

from app.schemas import AlertReason, BusinessAlert, ForecastResponse, InventoryResponse, ReadinessResponse
from app.services import finance, forecast, readiness
from app.services.finance import ZERO, q4


def evaluate(
    projection: ForecastResponse,
    profile: ReadinessResponse,
    coverage: dict,
    receivables: dict,
    inventory: InventoryResponse,
    weekly_bills: Decimal,
    weekly_collections: Decimal,
) -> BusinessAlert:
    assert projection.horizon_days == 30
    as_of = projection.as_of
    limited = projection.limited_data
    if not coverage["opening_cash_set"]:
        return BusinessAlert(status="insufficient_data", as_of=as_of, limited_data=True, reasons=[])

    cash = projection.daily[0].opening_cash
    reserve = projection.min_cash_reserve
    reasons: list[AlertReason] = []
    first_negative = next((day for day in projection.daily[:14] if day.closing_cash < ZERO), None)
    if first_negative:
        lowest = min(projection.daily[:14], key=lambda day: day.closing_cash)
        evidence = {
            "date": first_negative.date.isoformat(), "amount": str(first_negative.closing_cash),
            "lowest_date": lowest.date.isoformat(), "lowest_amount": str(lowest.closing_cash),
            "gap_vs_reserve": str(reserve - lowest.closing_cash),
        }
        outflow = next((cause for cause in projection.causes if cause.kind == "outflow"
                        and cause.due_on is not None and cause.due_on <= first_negative.date), None)
        if outflow and outflow.due_on:
            evidence.update(outflow_amount=str(outflow.amount), outflow_date=outflow.due_on.isoformat())
        reasons.append(AlertReason(code="negative_cash", severity="critical", evidence=evidence))
    if cash < reserve:
        reasons.append(AlertReason(code="cash_below_reserve", severity="critical",
                                   evidence={"cash": str(cash), "reserve": str(reserve)}))
    first_breach = next((day for day in projection.daily if day.closing_cash < reserve), None)
    if first_breach:
        days = (first_breach.date - as_of).days
        reasons.append(AlertReason(code="reserve_breach", severity="critical" if days <= 7 else "watch",
                                   evidence={"date": first_breach.date.isoformat(),
                                             "cash": str(first_breach.closing_cash), "reserve": str(reserve)}))
    red_count = sum(dim.status == "red" for dim in profile.dimensions)
    if red_count >= 2:
        reasons.append(AlertReason(code="readiness", severity="critical", evidence={"count": str(red_count)}))
    owed = Decimal(receivables["total"])
    overdue = Decimal(receivables["overdue_amount"])
    if owed > ZERO and overdue * 100 > owed * 30:
        reasons.append(AlertReason(code="overdue_dues", severity="watch", evidence={
            "percent": str(q4(overdue / owed * 100)), "overdue": str(overdue),
        }))
    if weekly_bills > ZERO and weekly_bills > cash + weekly_collections:
        reasons.append(AlertReason(code="weekly_bills", severity="watch", evidence={
            "bills": str(weekly_bills), "available": str(cash + weekly_collections),
            "collections": str(weekly_collections),
        }))
    stock = inventory.total_stock_value
    slow_stock = inventory.slow_stock_value_flagged
    if stock > ZERO and slow_stock * 100 > stock * 25:
        reasons.append(AlertReason(code="slow_stock", severity="watch", evidence={
            "percent": str(inventory.slow_stock_pct_of_inventory), "amount": str(slow_stock),
        }))
    reasons.sort(key=lambda reason: reason.severity != "critical")
    status = reasons[0].severity if reasons else "healthy"
    return BusinessAlert(status=status, as_of=as_of, limited_data=limited, reasons=reasons)


def for_business(
    db: Session, business_id: uuid.UUID, as_of: dt.date, *,
    projection: ForecastResponse | None = None,
    cash: dict | None = None,
    receivables: dict | None = None,
    inventory: InventoryResponse | None = None,
    coverage: dict | None = None,
    profile: ReadinessResponse | None = None,
) -> BusinessAlert:
    coverage = coverage if coverage is not None else finance.get_data_coverage(db, business_id, as_of=as_of)
    if not coverage["opening_cash_set"]:
        return BusinessAlert(status="insufficient_data", as_of=as_of, limited_data=True, reasons=[])
    projection = projection if projection is not None and projection.horizon_days == 30 else forecast.build_forecast(
        db, business_id, days=30, as_of=as_of
    )
    cash = cash if cash is not None else finance.get_cash_position(db, business_id, as_of=as_of)
    receivables = receivables if receivables is not None else finance.get_receivables(db, business_id, as_of=as_of)
    inventory = inventory if inventory is not None else finance.get_inventory_insights(db, business_id, as_of=as_of)
    if profile is None:
        # Use the first 14 forecast days for readiness regardless of the chart view.
        readiness_window = projection.daily[:14]
        trough = min(readiness_window, key=lambda day: day.closing_cash)
        readiness_forecast = projection.model_copy(update={
            "horizon_days": 14, "daily": readiness_window,
            "lowest_cash_amount": trough.closing_cash, "lowest_cash_date": trough.date,
            "estimated_cash_gap_vs_zero": max(ZERO, -trough.closing_cash),
            "estimated_cash_gap_vs_reserve": max(ZERO, projection.min_cash_reserve - trough.closing_cash),
        })
        profile = readiness.evaluate_readiness(projection.currency, cash, receivables, inventory, coverage,
                                               readiness_forecast)
    week_end = as_of + dt.timedelta(days=7)
    bills = finance.get_open_transaction_balances(db, business_id, ("purchase", "expense"), as_of=as_of)
    expected = finance.get_open_transaction_balances(db, business_id, ("sale",), as_of=as_of)
    weekly_bills = sum((bill.balance_due for bill in bills if bill.due_date and bill.due_date <= week_end), ZERO)
    weekly_collections = sum((item.balance_due for item in expected
                              if item.due_date and as_of < item.due_date <= week_end), ZERO)
    return evaluate(projection, profile, coverage, receivables, inventory, weekly_bills, weekly_collections)

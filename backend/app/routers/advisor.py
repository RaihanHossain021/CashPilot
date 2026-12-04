import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.advisor.agent import ask_advisor
from app.auth import get_current_business_id, get_current_user
from app.db import get_db
from app.models import AdvisorLog, User
from app.schemas import AdvisorAskRequest, AdvisorAskResponse, AdvisorLogOut

router = APIRouter(prefix="/advisor", tags=["advisor"])


@router.post("/ask", response_model=AdvisorAskResponse)
def ask_advisor_endpoint(
    payload: AdvisorAskRequest,
    business_id: uuid.UUID = Depends(get_current_business_id),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AdvisorAskResponse:
    """Answer a financial question using strictly read-only, tenant-scoped tools."""
    return ask_advisor(
        db=db,
        business_id=business_id,
        user_id=current_user.id,
        question=payload.question,
        language=payload.language,
    )


@router.get("/history", response_model=list[AdvisorLogOut])
def advisor_history_endpoint(
    limit: int = Query(default=20, ge=1, le=50),
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> list[AdvisorLog]:
    """Return recent advisor exchanges for the authenticated business."""
    return (
        db.query(AdvisorLog)
        .filter(AdvisorLog.business_id == business_id)
        .order_by(AdvisorLog.created_at.desc())
        .limit(limit)
        .all()
    )


@router.delete("/history/{log_id}")
def delete_advisor_history_item(
    log_id: uuid.UUID,
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Delete a single advisor history log entry for the authenticated business."""
    row = (
        db.query(AdvisorLog)
        .filter(AdvisorLog.id == log_id, AdvisorLog.business_id == business_id)
        .first()
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Advisor log entry not found",
        )
    db.delete(row)
    db.commit()
    return {"deleted": True}


@router.delete("/history")
def clear_advisor_history(
    business_id: uuid.UUID = Depends(get_current_business_id),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    """Delete all advisor history log entries for the authenticated business."""
    deleted = (
        db.query(AdvisorLog)
        .filter(AdvisorLog.business_id == business_id)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": int(deleted or 0)}

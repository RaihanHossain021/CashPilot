from __future__ import annotations

import datetime as dt
import hashlib
import hmac
import logging
import secrets
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request, status
from google.auth.exceptions import GoogleAuthError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import create_access_token, hash_password, verify_password
from app.config import settings
from app.db import get_db
from app.models import PasswordResetChallenge, PendingRegistration, User
from app.schemas import (
    EmailCodeRequest,
    EmailRequest,
    GoogleSignInRequest,
    MessageResponse,
    PasswordResetConfirm,
    RegistrationCodeResponse,
    TokenResponse,
    UserLogin,
    UserOut,
    UserRegister,
)
from app.services import auth_email, google_identity

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

REGISTRATION_SENT_MESSAGE = "A verification code has been sent to your email address."
PASSWORD_RESET_SENT_MESSAGE = "If the address can receive password reset codes, one has been sent."


class _EmailRequestLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        while bucket and now - bucket[0] >= 3600:
            bucket.popleft()
        if len(bucket) >= settings.auth_email_requests_per_hour:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many email-code requests. Please wait before trying again.",
            )
        bucket.append(now)

    def reset(self) -> None:
        self._hits.clear()


email_request_limiter = _EmailRequestLimiter()


def _client_key(request: Request) -> str:
    if request.client is None:
        return "unknown"
    return request.client.host


def _now_utc() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _as_utc(value: dt.datetime) -> dt.datetime:
    return value.replace(tzinfo=dt.timezone.utc) if value.tzinfo is None else value


def _new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _code_digest(email: str, purpose: str, code: str) -> str:
    message = f"{purpose}\0{email}\0{code}".encode()
    return hmac.new(settings.jwt_secret.encode(), message, hashlib.sha256).hexdigest()


def _cooldown_remaining(last_sent_at: dt.datetime, now: dt.datetime) -> int:
    elapsed = (now - _as_utc(last_sent_at)).total_seconds()
    return max(0, settings.email_code_resend_seconds - int(elapsed))


def _require_email_sender() -> None:
    if not auth_email.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email code delivery is not configured. Set GMAIL_SMTP_USER and GMAIL_APP_PASSWORD.",
        )


def _send_code(email: str, code: str, purpose: str) -> None:
    try:
        auth_email.send_auth_code_email(email, code, purpose)
    except Exception as exc:
        logger.exception("Auth email delivery failed")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email delivery failed. Please try again later.",
        ) from exc


@router.post(
    "/register",
    response_model=RegistrationCodeResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def register(
    payload: UserRegister,
    request: Request,
    db: Session = Depends(get_db),
) -> RegistrationCodeResponse:
    """Send an email verification code; create the user only after verification."""
    email_request_limiter.check(_client_key(request))
    _require_email_sender()

    if db.query(User).filter(User.email == payload.email).first() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        )

    now = _now_utc()
    pending = (
        db.query(PendingRegistration)
        .filter(PendingRegistration.email == payload.email)
        .first()
    )
    if pending is not None:
        remaining = _cooldown_remaining(pending.last_sent_at, now)
        if remaining:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining} seconds before requesting another code.",
            )

    code = _new_code()
    if pending is None:
        pending = PendingRegistration(
            email=payload.email,
            name=payload.name,
            password_hash=hash_password(payload.password),
            code_digest=_code_digest(payload.email, "registration", code),
            attempts=0,
            expires_at=now + dt.timedelta(minutes=settings.email_code_expiry_minutes),
            last_sent_at=now,
        )
        db.add(pending)
    else:
        pending.name = payload.name
        pending.password_hash = hash_password(payload.password)
        pending.code_digest = _code_digest(payload.email, "registration", code)
        pending.attempts = 0
        pending.expires_at = now + dt.timedelta(minutes=settings.email_code_expiry_minutes)
        pending.last_sent_at = now

    try:
        db.flush()
        _send_code(payload.email, code, "registration")
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        ) from exc
    except Exception:
        db.rollback()
        raise

    return RegistrationCodeResponse(email=payload.email, message=REGISTRATION_SENT_MESSAGE)


@router.post(
    "/register/resend-code",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def resend_registration_code(
    payload: EmailRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    email_request_limiter.check(_client_key(request))
    _require_email_sender()

    pending = (
        db.query(PendingRegistration)
        .filter(PendingRegistration.email == payload.email)
        .first()
    )
    if pending is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No pending signup was found. Start registration again.",
        )

    now = _now_utc()
    remaining = _cooldown_remaining(pending.last_sent_at, now)
    if remaining:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Please wait {remaining} seconds before requesting another code.",
        )

    code = _new_code()
    pending.code_digest = _code_digest(payload.email, "registration", code)
    pending.attempts = 0
    pending.expires_at = now + dt.timedelta(minutes=settings.email_code_expiry_minutes)
    pending.last_sent_at = now
    try:
        db.flush()
        _send_code(payload.email, code, "registration")
        db.commit()
    except Exception:
        db.rollback()
        raise

    return MessageResponse(message=REGISTRATION_SENT_MESSAGE)


@router.post("/verify-email", response_model=TokenResponse)
def verify_email(
    payload: EmailCodeRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    pending = (
        db.query(PendingRegistration)
        .filter(PendingRegistration.email == payload.email)
        .with_for_update()
        .first()
    )
    if pending is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code is invalid or expired.",
        )

    if _as_utc(pending.expires_at) <= _now_utc():
        db.delete(pending)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code is invalid or expired.",
        )
    if pending.attempts >= settings.email_code_max_attempts:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect codes. Request a new code and try again.",
        )
    if not hmac.compare_digest(
        pending.code_digest,
        _code_digest(payload.email, "registration", payload.code),
    ):
        pending.attempts += 1
        db.commit()
        if pending.attempts >= settings.email_code_max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many incorrect codes. Request a new code and try again.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The verification code is incorrect.",
        )

    user = User(
        email=pending.email,
        password_hash=pending.password_hash,
        name=pending.name,
    )
    db.add(user)
    db.delete(pending)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists",
        ) from exc
    db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user.id),
        user=UserOut.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)) -> TokenResponse:
    """Authenticate an existing user and return a bearer JWT."""
    user = db.query(User).filter(User.email == payload.email).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = create_access_token(user.id)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/password-reset/request", response_model=MessageResponse)
def request_password_reset(
    payload: EmailRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    email_request_limiter.check(_client_key(request))
    _require_email_sender()

    now = _now_utc()
    challenge = (
        db.query(PasswordResetChallenge)
        .filter(PasswordResetChallenge.email == payload.email)
        .first()
    )
    if challenge is not None:
        remaining = _cooldown_remaining(challenge.last_sent_at, now)
        if remaining:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining} seconds before requesting another code.",
            )

    code = _new_code()
    if challenge is None:
        challenge = PasswordResetChallenge(
            email=payload.email,
            code_digest=_code_digest(payload.email, "password_reset", code),
            attempts=0,
            expires_at=now + dt.timedelta(minutes=settings.email_code_expiry_minutes),
            last_sent_at=now,
        )
        db.add(challenge)
    else:
        challenge.code_digest = _code_digest(payload.email, "password_reset", code)
        challenge.attempts = 0
        challenge.expires_at = now + dt.timedelta(minutes=settings.email_code_expiry_minutes)
        challenge.last_sent_at = now

    try:
        db.flush()
        _send_code(payload.email, code, "password_reset")
        db.commit()
    except Exception:
        db.rollback()
        raise
    return MessageResponse(message=PASSWORD_RESET_SENT_MESSAGE)


@router.post("/password-reset/confirm", response_model=MessageResponse)
def confirm_password_reset(
    payload: PasswordResetConfirm,
    db: Session = Depends(get_db),
) -> MessageResponse:
    challenge = (
        db.query(PasswordResetChallenge)
        .filter(PasswordResetChallenge.email == payload.email)
        .with_for_update()
        .first()
    )
    if challenge is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The reset code is invalid or expired.",
        )

    if _as_utc(challenge.expires_at) <= _now_utc():
        db.delete(challenge)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The reset code is invalid or expired.",
        )
    if challenge.attempts >= settings.email_code_max_attempts:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many incorrect codes. Request a new code and try again.",
        )
    if not hmac.compare_digest(
        challenge.code_digest,
        _code_digest(payload.email, "password_reset", payload.code),
    ):
        challenge.attempts += 1
        db.commit()
        if challenge.attempts >= settings.email_code_max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many incorrect codes. Request a new code and try again.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The reset code is incorrect.",
        )

    user = db.query(User).filter(User.email == payload.email).with_for_update().first()
    if user is None:
        db.delete(challenge)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The reset code is invalid or expired.",
        )

    user.password_hash = hash_password(payload.new_password)
    db.delete(challenge)
    db.commit()
    return MessageResponse(message="Password updated. You can now sign in.")


@router.post("/google", response_model=TokenResponse)
def google_sign_in(payload: GoogleSignInRequest, db: Session = Depends(get_db)) -> TokenResponse:
    """Verify a Google ID token and sign in or create a verified account."""
    try:
        claims = google_identity.verify_google_credential(payload.credential)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google sign-in credential is invalid or expired.",
        ) from exc
    except (GoogleAuthError, RuntimeError) as exc:
        logger.exception("Google sign-in could not verify the credential")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google sign-in is unavailable. Check the OAuth client configuration and try again.",
        ) from exc

    email = claims.get("email")
    email_verified = claims.get("email_verified")
    if not isinstance(email, str) or email_verified is not True:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google must provide a verified email address.",
        )
    email = email.strip().lower()
    if not email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account does not include an email address.",
        )

    user = db.query(User).filter(User.email == email).first()
    if user is None:
        raw_name = claims.get("name")
        name = raw_name.strip() if isinstance(raw_name, str) else ""
        if not name:
            name = email.split("@", 1)[0]
        user = User(
            email=email,
            name=name[:200],
            password_hash=hash_password(secrets.token_urlsafe(48)),
        )
        db.add(user)
        try:
            db.commit()
            db.refresh(user)
        except IntegrityError:
            db.rollback()
            user = db.query(User).filter(User.email == email).first()
            if user is None:
                raise

    return TokenResponse(
        access_token=create_access_token(user.id),
        user=UserOut.model_validate(user),
    )

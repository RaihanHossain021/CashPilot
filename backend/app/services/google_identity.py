from google.auth.transport.requests import Request
from google.oauth2 import id_token

from app.config import settings


def verify_google_credential(credential: str) -> dict[str, object]:
    if not settings.google_client_id.strip():
        raise RuntimeError("Google sign-in is not configured")
    return id_token.verify_oauth2_token(
        credential,
        Request(),
        settings.google_client_id.strip(),
    )

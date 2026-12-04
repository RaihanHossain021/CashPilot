from fastapi import APIRouter, Depends

from app.auth import get_current_user
from app.models import User
from app.schemas import VoiceCommandParseRequest, VoiceCommandParseResponse
from app.services.voice import parse_voice_command

router = APIRouter(prefix="/voice", tags=["voice assistant"])


@router.post("/parse-command", response_model=VoiceCommandParseResponse)
def parse_voice_command_endpoint(
    payload: VoiceCommandParseRequest,
    current_user: User = Depends(get_current_user),
) -> VoiceCommandParseResponse:
    """Parse a possible command into a draft; this endpoint never writes records."""
    return parse_voice_command(payload=payload, user_id=current_user.id)

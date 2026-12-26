import asyncio
import logging
from django.conf import settings
from asgiref.sync import async_to_sync


async def revoke(room, user):
    from livekit import api

    async with (
        asyncio.timeout(5),
        api.LiveKitAPI(
            settings.LIVEKIT_URL, settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET
        ) as client,
    ):
        if user:
            await client.room.remove_participant(
                api.RoomParticipantIdentity(room=str(room), identity=str(user))
            )
        else:
            await client.room.delete_room(api.DeleteRoomRequest(room=str(room)))


def disconnect(room, user=None):
    if settings.LIVE:
        try:
            async_to_sync(revoke)(room, user)
        except Exception:
            logging.getLogger(__name__).warning(
                "LiveKit participant or room unavailable during cleanup"
            )

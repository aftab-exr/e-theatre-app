import asyncio
import logging
import time

from asgiref.sync import async_to_sync
from django.conf import settings


async def revoke(room, user, blocked):
    from livekit import api

    async with (
        asyncio.timeout(5),
        api.LiveKitAPI(
            settings.LIVEKIT_URL, settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET
        ) as client,
    ):
        if user:
            identity = api.RoomParticipantIdentity(room=str(room), identity=str(user))
            if blocked:
                # Cloud compares whole-second nbf values strictly before the
                # cutoff. Include tokens issued in the same second as the ban.
                identity.revoke_token_ts = int(time.time()) + 1
            await client.room.remove_participant(identity)
        else:
            await client.room.delete_room(api.DeleteRoomRequest(room=str(room)))


def disconnect(room, user=None, *, blocked=False):
    if settings.LIVE:
        from aiohttp import ClientError
        from livekit import api

        try:
            async_to_sync(revoke)(room, user, blocked)
        except (
            api.ServerError,
            ClientError,
            OSError,
            ValueError,
            RuntimeError,
        ) as error:
            # The socket close can make the SDK leave before the service RPC.
            # We still call RemoveParticipant for Cloud token revocation.
            if (
                isinstance(error, api.ServerError)
                and error.code == api.ServerErrorCode.NOT_FOUND
            ):
                return True
            logging.getLogger(__name__).warning(
                "LiveKit cleanup failed (%s)", type(error).__name__
            )
            return False
    return True

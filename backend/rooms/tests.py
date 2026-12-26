import asyncio
import time
from unittest.mock import patch

import jwt
from channels.testing import WebsocketCommunicator
from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import TestCase, TransactionTestCase
from e_theatre_project.asgi import application
from rest_framework.test import APIClient

from .models import Room


class Access(TestCase):
    def test_public_join_leave_and_block(self):
        host, guest = APIClient(), APIClient()
        host.force_login(User.objects.create_user("owner"))
        member = User.objects.create_user("viewer")
        guest.force_login(member)
        base = "/api/rooms/"
        room = host.post(base, {"name": "Cinema"}).json()
        path = base + room["id"] + "/"
        self.assertEqual(guest.get(base + "?q=cin").json()[0]["id"], room["id"])
        self.assertEqual(guest.get(path).status_code, 404)
        self.assertEqual(guest.post(path + "join/").status_code, 200)
        self.assertEqual(guest.post(path + "leave/").status_code, 204)
        self.assertEqual(guest.get(path).status_code, 404)
        guest.post(path + "join/")
        self.assertEqual(
            host.post(path + "remove/", {"user": member.pk}).status_code, 204
        )
        self.assertEqual(guest.post(path + "join/").status_code, 403)

    def test_creation_throttle(self):
        client = APIClient()
        client.force_login(User.objects.create_user("limited", pk=9987))
        for _ in range(10):
            self.assertEqual(
                client.post("/api/rooms/", {"name": "Test"}).status_code, 201
            )
        self.assertEqual(client.post("/api/rooms/", {"name": "Test"}).status_code, 429)

    def test_private(self):
        host, guest = APIClient(), APIClient()
        host.force_login(User.objects.create_user("host"))
        guest.force_login(User.objects.create_user("guest"))
        base = "/api/rooms/"
        self.assertEqual(
            host.post(
                base, {"name": "x", "current_video_url": "http://bad.org/x.mp4"}
            ).status_code,
            400,
        )
        room = host.post(base, {"name": "Test", "private": True}).json()
        path = base + room["id"] + "/"
        self.assertEqual(guest.get(base).json(), [])
        self.assertEqual(guest.post(path + "join/").status_code, 403)
        with patch("django.core.signing.time.time", return_value=time.time() - 86410):
            expired = host.post(path + "join/").json()["invite"]
        self.assertEqual(
            guest.post(path + "join/", {"invite": expired}).status_code, 403
        )
        token = host.post(path + "join/").json()["invite"]
        before = cache.get("lobby:version")
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(
                guest.post(path + "join/", {"invite": token}).status_code, 200
            )
        self.assertNotEqual(cache.get("lobby:version"), before)
        with self.captureOnCommitCallbacks() as callbacks:
            self.assertEqual(guest.post(path + "join/").status_code, 200)
        self.assertEqual(callbacks, [])
        self.assertEqual(guest.post(path + "media/").status_code, 503)

        key = "test-only-" * 6
        with self.settings(LIVE=True, LIVEKIT_API_KEY="test", LIVEKIT_API_SECRET=key):
            for client in (host, guest):
                token = client.post(path + "media/").json()["token"]
                decoded = jwt.decode(token, key, algorithms=["HS256"])
                self.assertEqual(decoded["video"]["room"], room["id"])
                self.assertEqual(decoded["video"]["canPublish"], client is host)
        self.assertEqual(guest.patch(path, {"name": "bad"}).status_code, 403)
        self.assertEqual(guest.delete(path).status_code, 403)
        self.assertEqual(host.delete(path).status_code, 204)


class Sockets(TransactionTestCase):
    def setUp(self):
        # Each async test runs on a new loop. Recreate the configured layer so
        # channels_redis cannot reuse asyncio locks from a closed test loop.
        self.enterContext(self.settings(CHANNEL_LAYERS=settings.CHANNEL_LAYERS))
        host, guest = (
            User.objects.create_user("host"),
            User.objects.create_user("guest"),
        )
        room = Room.objects.create(host=host)
        room.members.add(host, guest)
        self.path = f"/ws/rooms/{room.pk}/"
        self.cookies = []
        for user in (host, guest):
            client = APIClient()
            client.force_login(user)
            self.cookies.append(
                b"sessionid=" + client.cookies["sessionid"].value.encode()
            )

    def test_multiple_viewers(self):
        room = Room.objects.get()
        for i in range(4):
            viewer = User.objects.create_user(f"viewer{i}")
            room.members.add(viewer)
            client = APIClient()
            client.force_login(viewer)
            self.cookies.append(
                b"sessionid=" + client.cookies["sessionid"].value.encode()
            )
        asyncio.run(self.watch_together())

    async def watch_together(self):
        clients = []

        async def read(client, kind):
            while True:
                data = await client.receive_json_from(timeout=5)
                if data["type"] == kind:
                    return data

        for cookie in [*self.cookies, self.cookies[-1]]:
            client = WebsocketCommunicator(
                application,
                self.path,
                headers=[(b"origin", b"http://localhost"), (b"cookie", cookie)],
            )
            self.assertTrue((await client.connect(timeout=5))[0])
            clients.append(client)
            await read(client, "state")
            users = (await read(client, "presence"))["users"]
        self.assertEqual(len(users), 6)
        await clients[-1].disconnect()
        clients.pop()
        await clients[0].send_json_to({"type": "seek", "position": 19})
        for client in clients:
            self.assertEqual((await read(client, "state"))["position"], 19)
        await clients[-1].send_json_to({"type": "chat", "text": "Still here"})
        for client in clients:
            self.assertEqual((await read(client, "chat"))["username"], "viewer3")
        for client in clients:
            await client.disconnect()

    def test_sync(self):

        asyncio.run(self.exercise())

    async def exercise(self):
        def socket(cookie):
            return WebsocketCommunicator(
                application,
                self.path,
                headers=[(b"origin", b"http://localhost"), (b"cookie", cookie)],
            )

        async def read(client, kind):
            while True:
                event = await client.receive_json_from(timeout=3)
                if event["type"] == kind:
                    return event

        anonymous = socket(b"")
        self.assertFalse((await anonymous.connect(timeout=1))[0])
        await anonymous.disconnect()
        host, guest = map(socket, self.cookies)
        self.assertTrue((await host.connect(timeout=1))[0])
        await read(host, "state")
        await host.send_to(text_data="{")
        self.assertEqual(
            (await read(host, "error"))["message"], "Invalid room command."
        )
        await host.send_json_to({"type": "seek", "position": -1})
        await read(host, "error")
        await host.send_json_to({"type": "play", "position": 23})
        self.assertTrue((await read(host, "state"))["playing"])
        await guest.connect(timeout=1)
        self.assertEqual((await read(guest, "state"))["position"], 23)
        await guest.send_json_to({"type": "pause", "position": 0})
        self.assertEqual((await read(guest, "error"))["message"], "Host only.")
        await guest.send_json_to({"type": "chat", "text": "Hello"})
        self.assertEqual((await read(host, "chat"))["username"], "guest")
        await guest.disconnect()
        guest = socket(self.cookies[1])
        await guest.connect(timeout=1)
        self.assertEqual((await read(guest, "history"))["items"][0]["text"], "Hello")
        await read(guest, "presence")
        await Session.objects.all().adelete()
        await guest.send_json_to({"type": "ping"})
        self.assertEqual((await guest.receive_output(timeout=3))["code"], 4403)
        await guest.disconnect()
        await host.disconnect()

    async def test_chat_ack_replay_and_missed_group_delivery(self):
        from channels.layers import get_channel_layer

        from .models import Message, Presence

        async def open_socket(cookie):
            client = WebsocketCommunicator(
                application,
                self.path,
                headers=[(b"origin", b"http://localhost"), (b"cookie", cookie)],
            )
            self.assertTrue((await client.connect(timeout=5))[0])
            for kind in ("history", "state", "presence"):
                self.assertEqual(
                    (await client.receive_json_from(timeout=5))["type"], kind
                )
            return client

        host = await open_socket(self.cookies[0])
        guest = await open_socket(self.cookies[1])
        self.assertEqual((await host.receive_json_from())["type"], "presence")
        # Simulate a lost Redis subscription while both TCP sockets stay open.
        group = "room." + self.path.split("/")[-2]
        layer = get_channel_layer()
        async for channel in Presence.objects.values_list("channel", flat=True):
            await layer.group_discard(group, channel)
        event = {
            "type": "chat",
            "text": "hello",
            "clientId": "50a1d7e4-dda5-41c2-a3c4-68a921f0923c",
        }
        await guest.send_json_to(event)
        ack = await guest.receive_json_from(timeout=5)
        self.assertTrue(ack["ack"])
        self.assertEqual(ack["username"], "guest")
        self.assertTrue(ack["sent"])
        await guest.send_json_to(event)
        self.assertEqual((await guest.receive_json_from())["id"], ack["id"])
        self.assertEqual(await Message.objects.acount(), 1)
        await host.send_json_to({"type": "ping", "messageIds": []})
        for kind in ("state", "presence", "history"):
            packet = await host.receive_json_from(timeout=5)
            self.assertEqual(packet["type"], kind)
        self.assertEqual(packet["items"][0]["id"], ack["id"])
        await guest.send_json_to({"type": "chat", "text": "resumed"})
        self.assertEqual((await host.receive_json_from(timeout=5))["text"], "resumed")
        self.assertTrue((await guest.receive_json_from())["ack"])
        await guest.disconnect()
        await host.disconnect()

    async def test_guest_controls_and_removed_membership(self):
        from channels.db import database_sync_to_async

        from .models import Presence

        guest = WebsocketCommunicator(
            application,
            self.path,
            headers=[(b"origin", b"http://localhost"), (b"cookie", self.cookies[1])],
        )
        self.assertTrue((await guest.connect(timeout=5))[0])
        for _ in range(3):
            await guest.receive_json_from()
        for kind in ("play", "pause", "seek"):
            await guest.send_json_to({"type": kind, "position": 27})
            self.assertEqual((await guest.receive_json_from())["message"], "Host only.")
        room = await Room.objects.aget()
        self.assertEqual(room.current_timestamp, 0)
        self.assertEqual(room.playback_state, "paused")

        @database_sync_to_async
        def remove():
            client = APIClient()
            client.cookies["sessionid"] = self.cookies[0].decode().split("=")[1]
            return client.post(
                f"/api/rooms/{room.pk}/remove/",
                {"user": User.objects.get(username="guest").pk},
            ).status_code

        self.assertEqual(await remove(), 204)
        self.assertFalse(await Presence.objects.aexists())
        self.assertEqual(await guest.receive_json_from(), {"type": "removed"})
        self.assertEqual((await guest.receive_output(timeout=5))["code"], 4403)
        await guest.disconnect()

    async def test_lobby_recovers_missed_end_on_heartbeat(self):
        from channels.db import database_sync_to_async
        from channels.layers import get_channel_layer

        lobby = WebsocketCommunicator(
            application,
            "/ws/lobby/",
            headers=[(b"origin", b"http://localhost"), (b"cookie", self.cookies[1])],
        )
        self.assertTrue((await lobby.connect(timeout=5))[0])
        layer = get_channel_layer()
        send = layer.group_send

        async def lose_lobby(group, event):
            if group != "lobby":
                await send(group, event)

        @database_sync_to_async
        def end():
            client = APIClient()
            client.cookies["sessionid"] = self.cookies[0].decode().split("=")[1]
            room = Room.objects.get()
            with patch.object(layer, "group_send", lose_lobby):
                self.assertEqual(
                    client.delete(f"/api/rooms/{room.pk}/").status_code, 204
                )
            self.assertFalse(Room.objects.filter(pk=room.pk).exists())
            client.cookies["sessionid"] = self.cookies[1].decode().split("=")[1]
            response = client.get("/api/rooms/")
            self.assertIn("no-store", response["Cache-Control"])
            self.assertEqual(response.json(), [])
            self.assertEqual(
                client.post(f"/api/rooms/{room.pk}/join/").status_code, 404
            )

        try:
            await end()
            await lobby.send_to(text_data="ping")
            self.assertEqual(await lobby.receive_from(), "changed")
            self.assertEqual(await lobby.receive_from(), "pong")
            await lobby.send_to(text_data="ping")
            self.assertEqual(await lobby.receive_from(), "pong")
        finally:
            await lobby.disconnect()

    async def test_removal_reaches_tabs_without_group_and_recovers_host_presence(self):
        from channels.db import database_sync_to_async
        from channels.layers import get_channel_layer

        from .models import Presence

        room = await Room.objects.aget()
        guest = await User.objects.aget(username="guest")
        connections = []

        async def read_presence(client):
            while True:
                event = await client.receive_json_from(timeout=3)
                if event["type"] == "presence":
                    return event

        @database_sync_to_async
        def remove():
            client = APIClient()
            client.cookies["sessionid"] = self.cookies[0].decode().split("=")[1]
            return client.post(
                f"/api/rooms/{room.pk}/remove/", {"user": guest.pk}
            ).status_code

        try:
            for index in (1, 1, 0):
                client = WebsocketCommunicator(
                    application,
                    self.path,
                    headers=[
                        (b"origin", b"http://localhost"),
                        (b"cookie", self.cookies[index]),
                    ],
                )
                self.assertTrue((await client.connect(timeout=5))[0])
                connections.append(client)
                before = await read_presence(client)
            self.assertEqual(len(before["users"]), 2)
            layer = get_channel_layer()
            async for row in Presence.objects.filter(room=room):
                await layer.group_discard(f"room.{room.pk}", row.channel)
            self.assertEqual(await remove(), 204)
            for tab in connections[:2]:
                while True:
                    event = await tab.receive_json_from(timeout=3)
                    if event["type"] == "removed":
                        break
                self.assertEqual((await tab.receive_output(timeout=3))["code"], 4403)
            host = connections[-1]
            await host.send_json_to({"type": "presence"})
            after = await read_presence(host)
            self.assertGreater(after["sequence"], before["sequence"])
            self.assertEqual([u["user_id"] for u in after["users"]], [room.host_id])
        finally:
            for client in connections:
                await client.disconnect()

    def test_revocation_uses_guest_identity_and_denies_new_media(self):
        from unittest.mock import AsyncMock

        room = Room.objects.get()
        guest = User.objects.get(username="guest")
        client = APIClient()
        client.force_login(room.host)
        path = f"/api/rooms/{room.pk}/"
        with self.settings(LIVE=True), patch("livekit.api.LiveKitAPI") as sdk:
            revoke = AsyncMock()
            sdk.return_value.__aenter__.return_value.room.remove_participant = revoke
            start = int(time.time())
            response = client.post(path + "remove/", {"user": guest.pk})
            self.assertEqual(response.status_code, 204)
            self.assertNotIn("X-Media-Cleanup", response)
            revoke.assert_awaited_once()
            identity = revoke.await_args.args[0]
            self.assertEqual(identity.room, str(room.pk))
            self.assertEqual(identity.identity, str(guest.pk))
            self.assertGreater(identity.revoke_token_ts, start)
            client.force_login(guest)
            self.assertEqual(client.post(path + "media/").status_code, 404)
            self.assertEqual(client.post(path + "join/").status_code, 403)

    def test_media_failure_never_rolls_back_removal(self):
        room = Room.objects.get()
        guest = User.objects.get(username="guest")
        client = APIClient()
        client.force_login(room.host)
        with (
            self.settings(LIVE=True),
            patch("rooms.media.revoke", side_effect=TimeoutError),
            self.assertLogs("rooms.media", level="WARNING"),
        ):
            response = client.post(f"/api/rooms/{room.pk}/remove/", {"user": guest.pk})
        self.assertEqual(response.status_code, 204)
        self.assertEqual(response["X-Media-Cleanup"], "unconfirmed")
        self.assertFalse(room.members.filter(pk=guest.pk).exists())
        self.assertTrue(room.blocked.filter(pk=guest.pk).exists())

    def test_livekit_already_disconnected_is_idempotent(self):
        from livekit import api

        from .media import disconnect

        missing = api.ServerError(
            api.ServerErrorCode.NOT_FOUND, "participant absent", status=404
        )
        with (
            self.settings(LIVE=True),
            patch("rooms.media.revoke", side_effect=missing) as rpc,
        ):
            self.assertTrue(disconnect("test-room", 42, blocked=True))
            rpc.assert_awaited_once_with("test-room", 42, True)

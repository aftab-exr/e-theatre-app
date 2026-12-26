import asyncio
import jwt
from django.contrib.sessions.models import Session
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase
from e_theatre_project.asgi import application
from .models import Room


from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient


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
                client.post("/api/rooms/", dict(name="Test")).status_code, 201
            )
        self.assertEqual(client.post("/api/rooms/", dict(name="Test")).status_code, 429)

    def test_private(self):
        host, guest = APIClient(), APIClient()
        host.force_login(User.objects.create_user("host"))
        guest.force_login(User.objects.create_user("guest"))
        base = "/api/rooms/"
        self.assertEqual(
            host.post(
                base, dict(name="x", current_video_url="http://bad.org/x.mp4")
            ).status_code,
            400,
        )
        room = host.post(base, dict(name="Test", private=True)).json()
        path = base + room["id"] + "/"
        self.assertEqual(guest.get(base).json(), [])
        self.assertEqual(guest.post(path + "join/").status_code, 403)
        token = host.post(path + "join/").json()["invite"]
        self.assertEqual(
            guest.post(path + "join/", dict(invite=token)).status_code, 200
        )
        self.assertEqual(guest.post(path + "media/").status_code, 503)

        key = "test-only-" * 6
        with self.settings(LIVE=True, LIVEKIT_API_KEY="test", LIVEKIT_API_SECRET=key):
            for client in (host, guest):
                token = client.post(path + "media/").json()["token"]
                decoded = jwt.decode(token, key, algorithms=["HS256"])
                self.assertEqual(decoded["video"]["room"], room["id"])
                self.assertEqual(decoded["video"]["canPublish"], client is host)
        self.assertEqual(guest.patch(path, dict(name="bad")).status_code, 403)
        self.assertEqual(guest.delete(path).status_code, 403)
        self.assertEqual(host.delete(path).status_code, 204)


class Sockets(TransactionTestCase):
    def setUp(self):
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
        await host.send_json_to(dict(type="seek", position=-1))
        await read(host, "error")
        await host.send_json_to(dict(type="play", position=23))
        self.assertTrue((await read(host, "state"))["playing"])
        await guest.connect(timeout=1)
        self.assertEqual((await read(guest, "state"))["position"], 23)
        await guest.send_json_to(dict(type="pause", position=0))
        self.assertEqual((await read(guest, "error"))["message"], "Host only.")
        await guest.send_json_to(dict(type="chat", text="Hello"))
        self.assertEqual((await read(host, "chat"))["username"], "guest")
        await guest.disconnect()
        guest = socket(self.cookies[1])
        await guest.connect(timeout=1)
        self.assertEqual((await read(guest, "history"))["items"][0]["text"], "Hello")
        await read(guest, "presence")
        await Session.objects.all().adelete()
        await guest.send_json_to(dict(type="ping"))
        self.assertEqual((await guest.receive_output(timeout=3))["code"], 4403)
        await guest.disconnect()
        await host.disconnect()

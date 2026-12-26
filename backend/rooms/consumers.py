import json
import time
from datetime import timedelta
from asgiref.sync import async_to_sync
from channels.generic.websocket import WebsocketConsumer
from django.contrib.auth import get_user
from django.http import HttpRequest
from django.contrib.sessions.backends.db import SessionStore
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from .models import Room, Message, Presence


def limited(key, count, seconds):
    key = f"{key}:{int(time.time()) // seconds}"
    cache.add(key, 0, seconds + 1)
    return cache.incr(key) > count


def state(room):
    return dict(
        type="state",
        src=room.current_video_url,
        playing=room.playback_state == "playing",
        position=room.current_timestamp,
        updated=room.updated.timestamp(),
        now=time.time(),
    )


def message(row):
    return dict(
        type="chat",
        id=row.pk,
        username=row.author.username,
        text=row.body,
        sent=row.sent.isoformat(),
    )


class RoomConsumer(WebsocketConsumer):
    def connect(self):
        self.user = self.scope["user"]
        self.pk = self.scope["url_route"]["kwargs"]["room_id"]
        self.group = f"room.{self.pk}"
        if not self.user.is_authenticated or not self.authorized():
            self.close()
            return
        self.accept()
        async_to_sync(self.channel_layer.group_add)(self.group, self.channel_name)
        self.touch()
        rows = (
            Message.objects.filter(room_id=self.pk)
            .select_related("author")
            .order_by("-id")[:100]
        )
        self.emit(
            dict(type="history", items=list(reversed([message(row) for row in rows])))
        )
        self.emit(state(Room.objects.get(pk=self.pk)))
        self.presence()

    def authorized(self):
        request = HttpRequest()
        request.session = SessionStore(session_key=self.scope["session"].session_key)
        return (
            get_user(request).pk == self.user.pk
            and Room.objects.filter(pk=self.pk, members=self.user).exists()
        )

    def touch(self):
        now = timezone.now()
        if not Presence.objects.filter(channel=self.channel_name).update(seen=now):
            Presence.objects.create(
                channel=self.channel_name, room_id=self.pk, user=self.user
            )
        # One sweep per minute across workers, even with many active rooms.
        if cache.add("presence:sweep", 1, timeout=60):
            Presence.objects.filter(seen__lt=now - timedelta(seconds=65)).delete()

    def presence(self, local=False):
        users = (
            Presence.objects.filter(
                room_id=self.pk, seen__gte=timezone.now() - timedelta(seconds=65)
            )
            .values("user_id", "user__username")
            .distinct()
        )
        send = self.emit if local else self.broadcast
        send(dict(type="presence", users=list(users)))

    def disconnect(self, code):
        async_to_sync(self.channel_layer.group_discard)(self.group, self.channel_name)
        if Presence.objects.filter(channel=self.channel_name).delete()[0]:
            self.presence()

    def emit(self, payload):
        self.send(text_data=json.dumps(payload))

    def broadcast(self, payload):
        async_to_sync(self.channel_layer.group_send)(
            self.group, dict(type="deliver", payload=payload)
        )

    def deliver(self, event):
        payload = event["payload"]
        if payload["type"] == "closed" or not self.authorized():
            return self.close(4403)
        if payload["type"] == "removed" and payload["user"] == self.user.pk:
            return self.close(4403)
        if payload["type"] != "removed":
            self.emit(payload)

    def receive(self, text_data=None, bytes_data=None):
        if limited(f"events:{self.user.pk}", 60, 10):
            return self.close(4429)
        if not self.authorized():
            return self.close(4403)
        try:
            data = (
                json.loads(text_data) if text_data and len(text_data) <= 4096 else None
            )
        except (ValueError, RecursionError):
            data = None
        kind = data.get("type") if isinstance(data, dict) else None
        if kind == "ping":
            async_to_sync(self.channel_layer.group_add)(self.group, self.channel_name)
            self.touch()
            self.emit(state(Room.objects.get(pk=self.pk)))
            self.presence(local=True)
            return
        if kind == "chat":
            body = data.get("text")
            if limited(f"chat:{self.user.pk}", 8, 10):
                return self.emit(
                    dict(type="error", message="Slow down and try again shortly.")
                )
            if (
                isinstance(body, str)
                and 0 < len(body) <= 500
                and body.strip()
                and "\x00" not in body
            ):
                try:
                    body.encode()
                except UnicodeError:
                    return self.close(4400)
                row = Message.objects.create(
                    room_id=self.pk, author=self.user, body=body.strip()
                )
                old = Message.objects.filter(room_id=self.pk).order_by("-id")
                old.filter(pk__in=list(old.values_list("pk", flat=True)[100:])).delete()
                return self.broadcast(message(row))
        if kind in ("play", "pause", "seek"):
            position = data.get("position")
            if type(position) in (float, int) and 0 <= position <= 604800:
                with transaction.atomic():
                    room = Room.objects.select_for_update().get(pk=self.pk)
                    if room.host_id != self.user.pk:
                        return self.emit(dict(type="error", message="Host only."))
                    if kind != "seek":
                        room.playback_state = "playing" if kind == "play" else "paused"
                    room.current_timestamp = position
                    room.updated = timezone.now()
                    room.save(
                        update_fields=["playback_state", "current_timestamp", "updated"]
                    )
                return self.broadcast(state(room))
        self.emit(dict(type="error", message="Invalid room command."))

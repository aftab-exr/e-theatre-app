import json
import time
from datetime import timedelta
from uuid import UUID

from asgiref.sync import async_to_sync
from channels.generic.websocket import WebsocketConsumer
from django.contrib.auth import get_user
from django.contrib.sessions.backends.db import SessionStore
from django.core.cache import cache
from django.db import transaction
from django.http import HttpRequest
from django.utils import timezone
from redis.exceptions import RedisError

from .models import Message, Presence, Room


def limited(key, count, seconds):
    key = f"{key}:{int(time.time()) // seconds}"
    cache.add(key, 0, seconds + 1)
    return cache.incr(key) > count


def state(room):
    return {
        "type": "state",
        "src": room.current_video_url,
        "name": room.name,
        "private": room.private,
        "playing": room.playback_state == "playing",
        "position": room.current_timestamp,
        "updated": room.updated.timestamp(),
        "now": time.time(),
    }


def message(row):
    return {
        "type": "chat",
        "id": row.pk,
        "clientId": str(row.client_id) if row.client_id else None,
        "username": row.author.username,
        "text": row.body,
        "sent": row.sent.isoformat(),
    }


def session_valid(scope):
    request = HttpRequest()
    request.session = SessionStore(session_key=scope["session"].session_key)
    return get_user(request).pk == scope["user"].pk


class LobbyConsumer(WebsocketConsumer):
    """Only signal invalidation. DRF still filters discovery by membership."""

    def connect(self):
        if not self.scope["user"].is_authenticated:
            return self.close()
        self.version = cache.get("lobby:version")
        async_to_sync(self.channel_layer.group_add)("lobby", self.channel_name)
        self.accept()

    def disconnect(self, code):
        async_to_sync(self.channel_layer.group_discard)("lobby", self.channel_name)

    def receive(self, text_data=None, bytes_data=None):
        if text_data != "ping" or limited(f"lobby:{self.scope['user'].pk}", 30, 60):
            return self.close(4400)
        if not session_valid(self.scope):
            return self.close(4403)
        async_to_sync(self.channel_layer.group_add)("lobby", self.channel_name)
        # A lost group membership can leave a healthy socket with stale data.
        # Repair it on the existing heartbeat without polling the rooms table.
        version = cache.get("lobby:version")
        if self.version != version:
            self.version = version
            self.send(text_data="changed")
        self.send(text_data="pong")

    def changed(self, event):
        if not session_valid(self.scope):
            return self.close(4403)
        self.version = event.get("version")
        self.send(text_data="changed")


class RoomConsumer(WebsocketConsumer):
    def connect(self):
        self.user = self.scope["user"]
        self.pk = self.scope["url_route"]["kwargs"]["room_id"]
        self.group = f"room.{self.pk}"
        if not self.user.is_authenticated or not self.authorized():
            self.close()
            return
        async_to_sync(self.channel_layer.group_add)(self.group, self.channel_name)
        if not self.touch():
            return self.close()
        self.accept()
        self.history()
        self.snapshot()
        self.presence_sequence = 0
        self.presence()
        self.broadcast({"type": "presence"}, skip_sender=True)

    def snapshot(self):
        room = Room.objects.filter(pk=self.pk).first()
        if not room:
            return self.ended()
        self.emit(state(room))

    def history(self):
        rows = (
            Message.objects.filter(room_id=self.pk)
            .select_related("author")
            .order_by("-id")[:100]
        )
        self.emit(
            {"type": "history", "items": list(reversed([message(row) for row in rows]))}
        )

    def authorized(self):
        return (
            session_valid(self.scope)
            and Room.objects.filter(pk=self.pk, members=self.user).exists()
        )

    def ended(self):
        self.emit({"type": "closed"})
        self.close(4404)

    def touch(self):
        now = timezone.now()
        if not Presence.objects.filter(channel=self.channel_name).update(seen=now):
            # Serialize a new tab with concurrent removal or theatre deletion.
            with transaction.atomic():
                room = Room.objects.select_for_update().filter(pk=self.pk).first()
                if not room or not room.members.filter(pk=self.user.pk).exists():
                    return False
                Presence.objects.create(
                    channel=self.channel_name, room=room, user=self.user
                )
        # One sweep per minute across workers, even with many active rooms.
        if cache.add("presence:sweep", 1, timeout=60):
            Presence.objects.filter(seen__lt=now - timedelta(seconds=65)).delete()

        return True

    def presence(self):
        users = (
            Presence.objects.filter(
                room_id=self.pk,
                user__joined_rooms=self.pk,
                seen__gte=timezone.now() - timedelta(seconds=65),
            )
            .values("user_id", "user__username")
            .distinct()
        )
        self.presence_sequence += 1
        self.emit(
            {
                "type": "presence",
                "sequence": self.presence_sequence,
                "users": list(users),
            }
        )

    def disconnect(self, code):
        removed = Presence.objects.filter(channel=self.channel_name).delete()[0]
        async_to_sync(self.channel_layer.group_discard)(self.group, self.channel_name)
        if removed:
            self.broadcast({"type": "presence"})

    def emit(self, payload):
        self.send(text_data=json.dumps(payload))

    def broadcast(self, payload, skip_sender=False):
        async_to_sync(self.channel_layer.group_send)(
            self.group,
            {
                "type": "deliver",
                "payload": payload,
                "skip": self.channel_name if skip_sender else None,
            },
        )

    def deliver(self, event):
        if getattr(self, "revoked", False) or event.get("skip") == self.channel_name:
            return
        payload = event["payload"]
        kind = payload["type"]
        if kind == "closed":
            return self.ended()
        if kind == "removed" and payload["user"] == self.user.pk:
            self.revoked = True
            self.emit({"type": "removed"})
            return self.close(4403)
        if not self.authorized():
            return self.deny()
        # Recompute from current membership instead of forwarding stale queued lists.
        if kind in ("removed", "presence"):
            return self.presence()
        if kind == "metadata":
            return self.snapshot()
        if kind == "state":
            # Include time spent queued before this recipient's permission check.
            payload = {**payload, "now": time.time()}
        self.emit(payload)

    def deny(self):
        if not Room.objects.filter(pk=self.pk).exists():
            return self.ended()
        self.close(4403)

    def receive(self, text_data=None, bytes_data=None):
        if limited(f"events:{self.user.pk}", 60, 10):
            return self.close(4429)
        if not self.authorized():
            return self.deny()
        try:
            data = (
                json.loads(text_data) if text_data and len(text_data) <= 4096 else None
            )
        except (ValueError, RecursionError):
            data = None
        kind = data.get("type") if isinstance(data, dict) else None
        if kind == "presence":
            if limited(f"roster:{self.user.pk}", 20, 10):
                return self.emit(
                    {"type": "error", "message": "Slow down and try again."}
                )
            return self.presence()
        if kind == "ping":
            async_to_sync(self.channel_layer.group_add)(self.group, self.channel_name)
            if not self.touch():
                return self.deny()
            self.snapshot()
            self.presence()
            recent_ids = list(
                Message.objects.filter(room_id=self.pk)
                .order_by("-id")
                .values_list("id", flat=True)[:100]
            )
            if data.get("messageIds") != recent_ids[::-1]:
                self.history()
            return
        if kind == "chat":
            body = data.get("text")
            if limited(f"chat:{self.user.pk}", 8, 10):
                return self.emit(
                    {"type": "error", "message": "Slow down and try again shortly."}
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
                raw_id = data.get("clientId")
                if raw_id is not None:
                    try:
                        client_id = UUID(str(raw_id))
                    except ValueError:
                        return self.emit(
                            {"type": "error", "message": "Invalid message ID."}
                        )
                    row, created = Message.objects.get_or_create(
                        room_id=self.pk,
                        author=self.user,
                        client_id=client_id,
                        defaults={"body": body.strip()},
                    )
                    if not created and row.body != body.strip():
                        return self.emit(
                            {"type": "error", "message": "Message ID already used."}
                        )
                else:
                    # In-flight clients from before the deploy have no retry key.
                    row = Message.objects.create(
                        room_id=self.pk, author=self.user, body=body.strip()
                    )
                    created = True
                saved = message(row)
                self.emit({**saved, "ack": True})
                if created:
                    try:
                        self.broadcast(saved, skip_sender=True)
                    except (RedisError, OSError):
                        self.emit(
                            {
                                "type": "error",
                                "message": "Message saved. Live delivery is delayed.",
                            }
                        )
                    old = Message.objects.filter(room_id=self.pk).order_by("-id")
                    old.filter(
                        pk__in=list(old.values_list("pk", flat=True)[100:])
                    ).delete()
                return
        if kind in ("play", "pause", "seek"):
            position = data.get("position")
            if type(position) in (float, int) and 0 <= position <= 604800:
                with transaction.atomic():
                    room = Room.objects.select_for_update().filter(pk=self.pk).first()
                    if not room:
                        return self.ended()
                    if room.host_id != self.user.pk:
                        return self.emit({"type": "error", "message": "Host only."})
                    if kind != "seek":
                        room.playback_state = "playing" if kind == "play" else "paused"
                    room.current_timestamp = position
                    room.updated = timezone.now()
                    room.save(
                        update_fields=["playback_state", "current_timestamp", "updated"]
                    )
                current = {**state(room), "seek": kind == "seek"}
                self.emit(current)
                return self.broadcast(current, skip_sender=True)
        self.emit({"type": "error", "message": "Invalid room command."})

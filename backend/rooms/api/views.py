from rooms.media import disconnect
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.core import signing
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import viewsets, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rooms.models import Room
from .serializers import RoomSerializer


def notify(room, kind, **data):
    transaction.on_commit(
        lambda: async_to_sync(get_channel_layer().group_send)(
            f"room.{room.pk}", {"type": "deliver", "payload": {"type": kind, **data}}
        )
    )


def invite(room):
    return signing.TimestampSigner(salt="invite").sign(str(room.pk))


class RoomViewSet(viewsets.ModelViewSet):
    serializer_class = RoomSerializer
    lookup_value_converter = "uuid"
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_throttles(self):
        self.throttle_scope = {
            "create": "create",
            "media": "media",
            "join": "join",
        }.get(self.action)
        return super().get_throttles()

    def get_queryset(self):
        return Room.objects.select_related("host").filter(members=self.request.user)

    def list(self, request):
        q = request.query_params.get("q", "")
        if len(q) > 80 or "\x00" in q:
            raise serializers.ValidationError({"detail": "Invalid search text."})
        rooms = (
            Room.objects.filter(
                Q(private=False) | Q(members=request.user), name__icontains=q
            )
            .exclude(blocked=request.user)
            .distinct()
            .order_by("-created_at")
        )
        return Response(
            list(rooms.values("id", "name", "private", "host__username")[:100])
        )

    @transaction.atomic
    def perform_create(self, serializer):
        room = serializer.save(host=self.request.user)
        room.members.add(self.request.user)

    def owned(self):
        room = self.get_object()
        if room.host_id != self.request.user.id:
            raise PermissionDenied("Only the host can do this.")
        return room

    def partial_update(self, request, pk=None):
        room = self.owned()
        form = self.get_serializer(room, data=request.data, partial=True)
        form.is_valid(raise_exception=True)
        form.save(playback_state="paused", current_timestamp=0, updated=timezone.now())
        notify(room, "reload")
        return Response(form.data)

    def destroy(self, request, pk=None):
        room = self.owned()
        key = room.pk
        room.delete()
        disconnect(key)
        async_to_sync(get_channel_layer().group_send)(
            f"room.{key}", {"type": "deliver", "payload": {"type": "closed"}}
        )
        return Response(status=204)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def join(self, request, pk=None):
        room = get_object_or_404(Room.objects.select_for_update(), pk=pk)
        if room.blocked.filter(pk=request.user.pk).exists():
            raise PermissionDenied("You were removed from this theatre.")
        if room.private and not room.members.filter(pk=request.user.pk).exists():
            token = (
                request.data.get("invite") if isinstance(request.data, dict) else None
            )
            try:
                if (
                    not isinstance(token, str)
                    or len(token) > 160
                    or not token.isascii()
                ):
                    raise signing.BadSignature()
                signed_id = signing.TimestampSigner(salt="invite").unsign(
                    token, max_age=86400
                )
                if signed_id != str(room.pk):
                    raise signing.BadSignature()
            except signing.BadSignature:
                raise PermissionDenied(
                    "Request a fresh private invitation from the host."
                )
        room.members.add(request.user)
        return Response(
            {
                **self.get_serializer(room).data,
                "live": settings.LIVE,
                "invite": invite(room)
                if request.user.pk == room.host_id and room.private
                else "",
            }
        )

    @action(detail=True, methods=["post"])
    def leave(self, request, pk=None):
        room = self.get_object()
        if room.host_id == request.user.pk:
            raise PermissionDenied("Close the theatre to end the party.")
        room.members.remove(request.user)
        disconnect(pk, request.user.pk)
        notify(room, "removed", user=request.user.pk)
        return Response(status=204)

    @action(detail=True, methods=["post"])
    @transaction.atomic
    def remove(self, request, pk=None):
        room = self.owned()
        target = serializers.IntegerField(
            min_value=1, max_value=2147483647
        ).run_validation(
            request.data.get("user") if isinstance(request.data, dict) else None
        )
        user = get_object_or_404(room.members.exclude(pk=room.host_id), pk=target)
        room.blocked.add(user)
        room.members.remove(user)
        transaction.on_commit(lambda: disconnect(room.pk, target))
        notify(room, "removed", user=target)
        return Response(status=204)

    @action(detail=True, methods=["post"])
    def media(self, request, pk=None):
        from datetime import timedelta
        from livekit import api

        room = self.get_object()
        if not settings.LIVE:
            return Response({"detail": "Screen sharing is disabled."}, status=503)
        host = room.host_id == request.user.pk
        grants = api.VideoGrants(
            room_join=True,
            room=str(pk),
            can_publish=host,
            can_publish_sources=["screen_share", "screen_share_audio"]
            if host
            else None,
            can_subscribe=True,
            can_publish_data=False,
        )
        token = (
            api.AccessToken(settings.LIVEKIT_API_KEY, settings.LIVEKIT_API_SECRET)
            .with_identity(str(request.user.pk))
            .with_grants(grants)
            .with_ttl(timedelta(minutes=2))
        )
        return Response({"token": token.to_jwt(), "url": settings.LIVEKIT_URL})

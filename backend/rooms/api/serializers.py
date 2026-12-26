from urllib.parse import urlsplit
from rest_framework import serializers
from rooms.models import Room


class RoomSerializer(serializers.ModelSerializer):
    host_name = serializers.ReadOnlyField(source="host.username")
    name = serializers.CharField(max_length=80)

    class Meta:
        model = Room
        fields = ("id", "name", "host", "host_name", "private", "current_video_url")
        read_only_fields = ("host",)

    def validate_current_video_url(self, value):
        if value:
            url = urlsplit(value)
            if (
                url.scheme != "https"
                or url.username is not None
                or not url.path.lower().endswith((".mp4", ".webm", ".m3u8"))
            ):
                raise serializers.ValidationError(
                    "Use a direct HTTPS MP4, WebM or HLS (.m3u8) link."
                )
        return value

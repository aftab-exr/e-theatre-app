from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from rest_framework import serializers


class Credentials(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(
        max_length=256, trim_whitespace=False, write_only=True
    )


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        max_length=256, trim_whitespace=False, write_only=True
    )
    password2 = serializers.CharField(
        max_length=256, trim_whitespace=False, write_only=True
    )
    email = serializers.EmailField(max_length=254)

    class Meta:
        model = User
        fields = ("username", "email", "password", "password2")

    def validate(self, attrs):
        if attrs.pop("password2") != attrs["password"]:
            raise serializers.ValidationError("Passwords must match.")
        validate_password(attrs["password"], User(**attrs))
        if User.objects.filter(email__iexact=attrs["email"]).exists():
            raise serializers.ValidationError("Email already registered.")
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(**validated_data)

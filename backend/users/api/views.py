from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from .serializers import Credentials, RegisterSerializer


def csrf_failure(request, reason=""):
    return JsonResponse({"detail": "Refresh the page and try again."}, status=403)


def profile(user):
    if user.is_authenticated:
        return dict(id=user.id, username=user.username, email=user.email)


@method_decorator(csrf_protect, name="dispatch")
class Session(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth"

    def post(self, request, mode):
        if mode == "logout":
            logout(request)
            return Response({"user": None})
        form = (RegisterSerializer if mode == "register" else Credentials)(
            data=request.data
        )
        form.is_valid(raise_exception=True)
        user = (
            form.save()
            if mode == "register"
            else authenticate(request, **form.validated_data)
        )
        if not user:
            return Response({"detail": "Invalid username or password."}, status=400)
        login(request, user)
        return Response({"user": profile(user)})


class Me(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        get_token(request)
        return Response({"user": profile(request.user)})

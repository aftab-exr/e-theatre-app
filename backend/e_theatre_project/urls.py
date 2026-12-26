from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, JsonResponse
from django.urls import path, include, re_path


def spa(request):
    index = settings.DIST / "index.html"
    if not index.is_file():
        return JsonResponse({"detail": "Build the frontend or use Vite."}, status=503)
    return FileResponse(
        index.open("rb"),
        content_type="text/html",
        headers={"Cache-Control": "no-cache"},
    )


urlpatterns = [
    path("admin/", admin.site.urls),
    path("auth/", include("users.api.urls")),
    path("api/", include("rooms.api.urls")),
    path("health/", lambda request: JsonResponse({"status": "ok"})),
    re_path(r"^(?!(?:admin|api|auth|ws|static|assets)/).*", spa),
]

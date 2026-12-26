from django.urls import path, re_path
from .views import Me, Session

urlpatterns = [
    path("me/", Me.as_view()),
    re_path(r"^(?P<mode>login|logout|register)/$", Session.as_view()),
]

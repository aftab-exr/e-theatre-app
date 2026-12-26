from django.test import TestCase, Client
from django.contrib.sessions.models import Session
from django.utils import timezone


class Accounts(TestCase):
    def test_session(self):
        c = Client(enforce_csrf_checks=True)
        data = dict(
            username="iris", password="Jade-trip-235!", email="iris@example.org"
        )
        self.assertEqual(c.post("/auth/login/", data).status_code, 403)
        c.get("/auth/me/")

        def post(mode, **body):
            return c.post(
                f"/auth/{mode}/", body, HTTP_X_CSRFTOKEN=c.cookies["csrftoken"].value
            )

        self.assertEqual(
            post("register", **data, password2=data["password"]).status_code, 200
        )
        self.assertEqual(c.get("/auth/me/").json()["user"]["username"], "iris")
        post("logout")
        self.assertEqual(c.get("/api/rooms/").status_code, 403)
        self.assertEqual(post("login", **data).status_code, 200)
        Session.objects.update(expire_date=timezone.now())
        self.assertIsNone(c.get("/auth/me/").json()["user"])

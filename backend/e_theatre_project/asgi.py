import os

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "e_theatre_project.settings")

from django.core.asgi import get_asgi_application

http = get_asgi_application()

from .routing import application_for

application = application_for(http)

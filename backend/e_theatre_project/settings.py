import os
import re
import secrets
import dj_database_url
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
PRODUCTION = os.getenv("PRODUCTION") == "1"
DEBUG = not PRODUCTION and os.getenv("DEBUG") == "1"
SECRET_KEY = (
    os.environ["SECRET_KEY"]
    if PRODUCTION
    else os.getenv("SECRET_KEY") or secrets.token_urlsafe(64)
)
# Accept configured hosts and the exact hostname assigned by Render.
# Never use a wildcard for production host validation.
ALLOWED_HOSTS = [
    host.strip()
    for host in (
        os.getenv("ALLOWED_HOSTS", "")
        if PRODUCTION
        else "localhost,127.0.0.1,testserver"
    ).split(",")
    if host.strip()
]
if PRODUCTION and os.getenv("RENDER") == "true":
    render_hostname = os.getenv("RENDER_EXTERNAL_HOSTNAME", "").strip()
    if re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.onrender\.com", render_hostname):
        if render_hostname not in ALLOWED_HOSTS:
            ALLOWED_HOSTS.append(render_hostname)
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = PRODUCTION
SESSION_COOKIE_AGE = 86400
SECURE_REFERRER_POLICY = "no-referrer"
if PRODUCTION:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = True
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = SECURE_HSTS_PRELOAD = True

DATABASES = {
    "default": dj_database_url.parse(
        os.environ["DATABASE_URL"]
        if PRODUCTION
        else os.getenv("DATABASE_URL") or f"sqlite:///{BASE_DIR}/db.sqlite3"
    )
}
REDIS = os.environ["REDIS_URL"] if PRODUCTION else os.getenv("REDIS_URL")
if PRODUCTION and (
    not REDIS
    or not REDIS.startswith(("redis://", "rediss://"))
    or DATABASES["default"]["ENGINE"] != "django.db.backends.postgresql"
    or len(SECRET_KEY) < 50
    or not ALLOWED_HOSTS
    or "*" in ALLOWED_HOSTS
):
    raise ValueError(
        "Production requires PostgreSQL, Redis, explicit hosts and a long secret."
    )
if REDIS:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS,
        }
    }
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [REDIS]},
    }
    if REDIS
    else {"BACKEND": "channels.layers.InMemoryChannelLayer"}
}
ASGI_APPLICATION = "e_theatre_project.asgi.application"
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication"
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.ScopedRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {
        "auth": "12/min",
        "create": "10/min",
        "media": "20/min",
        "join": "30/min",
    },
    "NUM_PROXIES": int(os.getenv("NUM_PROXIES", "0")),
}
CSRF_FAILURE_VIEW = "users.api.views.csrf_failure"
DATA_UPLOAD_MAX_MEMORY_SIZE = 65536
LIVEKIT_URL = os.getenv("LIVEKIT_URL", "")
LIVEKIT_API_KEY = os.getenv("LIVEKIT_API_KEY")
LIVEKIT_API_SECRET = os.getenv("LIVEKIT_API_SECRET")
LIVE = bool(
    (
        LIVEKIT_URL.startswith("wss://")
        or (not PRODUCTION and LIVEKIT_URL == "ws://127.0.0.1:7880")
    )
    and LIVEKIT_API_KEY
    and LIVEKIT_API_SECRET
)

INSTALLED_APPS = [
    "daphne",  # Must be first for Channels
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Our apps
    "rooms",
    "users",
    # 3rd Party Apps
    "rest_framework",
    "channels",
]


MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "e_theatre_project.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]


LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


STATIC_ROOT = BASE_DIR / "staticfiles"
DIST = BASE_DIR.parent / "frontend" / "dist"
if DIST.is_dir():
    WHITENOISE_ROOT = DIST
    MIDDLEWARE.insert(1, "whitenoise.middleware.WhiteNoiseMiddleware")

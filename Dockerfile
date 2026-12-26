FROM docker.io/library/node:22-bookworm-slim AS ui
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src/ ./src/
COPY frontend/public/ ./public/
RUN npm run build

FROM docker.io/library/python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8000
WORKDIR /app/backend
COPY requirements.txt /app/
RUN pip install --no-cache-dir -r /app/requirements.txt && useradd --create-home theatre
COPY backend/manage.py ./
COPY backend/e_theatre_project/ ./e_theatre_project/
COPY backend/rooms/ ./rooms/
COPY backend/users/ ./users/
COPY --from=ui /build/dist /app/frontend/dist
RUN python manage.py collectstatic --noinput
ENV PRODUCTION=1
USER theatre
EXPOSE 8000
CMD ["sh","-ec","python manage.py migrate --noinput && exec daphne -b 0.0.0.0 -p \"$PORT\" e_theatre_project.asgi:application"]

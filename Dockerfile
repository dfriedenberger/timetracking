# Stufe 1: Frontend-Abhängigkeiten (Vue, Chart.js, Icons) reproduzierbar aus dem Lockfile
FROM node:22-alpine AS frontend
WORKDIR /build
COPY htdocs/package.json htdocs/package-lock.json ./
RUN npm ci --omit=dev

# Stufe 2: Laufzeit (FastAPI liefert API und statisches Frontend aus)
FROM python:3.15-alpine
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py .
COPY src/ src/
COPY htdocs/ htdocs/
COPY --from=frontend /build/node_modules htdocs/node_modules

# Daten (projects.json, schedule.jsonl, startstop.json) werden als Volume nach /app/data gemountet
VOLUME /app/data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8080/health', timeout=2)" || exit 1

CMD ["python", "server.py"]

# timetracking
just another time tracking tool

Backend: FastAPI (`server.py`, Regeln in `src/calculate.py`).
Frontend: Vue 3 ohne Build-Schritt (`htdocs/`), Wochenansicht mit Drag and Drop.

## Installation

```
cd htdocs
npm install
```

```
docker build -t frittenburger/timetable:0.0.2 .
```

## Usage
```
python server.py
```

```
python dump.py
```

```
docker-compose up -d
```

localhost:8888

## Bedienung

- Block ziehen: verschieben (auch auf einen anderen Tag), Raster 15 Minuten
- Obere/untere Kante ziehen: Start bzw. Ende ändern
- Leeren Bereich ziehen: neuer Eintrag mit diesem Zeitraum
- Klick: Dialog zum Bearbeiten/Entfernen, Esc bricht einen Drag ab
- Tastatur am Block: Enter öffnen, Pfeil hoch/runter ±15 min, Pfeil links/rechts anderer Tag,
  Umschalt+Pfeil ändert das Ende, Entf löscht

## Tests

```
python -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest          # Auswertungsregeln und REST-API
node --test tests/js/               # Logik der Wochenansicht
cd tests/e2e && npm install && E2E_BROWSER=chrome npm test   # Browser (Chrome oder msedge)
```

Die Tests arbeiten auf temporären Daten, `data/` wird nicht verändert.

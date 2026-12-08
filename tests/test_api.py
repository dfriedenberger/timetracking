"""
Vertragstests für die REST-API (server.py).

Der Server nutzt relative Pfade (data/..., htdocs). Jeder Test läuft deshalb
in einem temporären Verzeichnis mit eigenen Testdaten. Die echten Daten
im Ordner data/ werden nie berührt.
"""
import importlib
import json
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REPO = Path(__file__).resolve().parent.parent

PROJEKTE = [
    {"id": "prj-a", "name": "Projekt A", "color": "yellow"},
    {"id": "break", "name": "Pause", "color": "orange"},
]
EINTRAEGE = [
    {"id": "e1", "project": "prj-a", "date": "2026-01-05", "start": "08:00", "end": "11:00"},
    {"id": "e2", "project": "break", "date": "2026-01-05", "start": "12:00", "end": "13:00"},
]


@pytest.fixture
def client(tmp_path, monkeypatch):
    data = tmp_path / "data"
    data.mkdir()
    (data / "projects.json").write_text(json.dumps(PROJEKTE), encoding="utf-8")
    (data / "schedule.jsonl").write_text(
        "".join(json.dumps(e) + "\n" for e in EINTRAEGE), encoding="utf-8")
    (data / "startstop.json").write_text(
        json.dumps({"date": "2026-01-05", "start": "07:00", "stop": "--:--"}),
        encoding="utf-8")
    (tmp_path / "htdocs").symlink_to(REPO / "htdocs")

    monkeypatch.chdir(tmp_path)
    monkeypatch.syspath_prepend(str(REPO))
    sys.modules.pop("server", None)
    server = importlib.import_module("server")
    yield TestClient(server.app)
    sys.modules.pop("server", None)


def schedule(client):
    return client.get("/api/schedule").json()


# --- Lesen -------------------------------------------------------------

def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json() == {"Status": "UP"}


def test_projects(client):
    r = client.get("/api/projects")
    assert r.status_code == 200 and r.json() == PROJEKTE


def test_schedule(client):
    assert schedule(client) == EINTRAEGE


def test_calculation(client):
    r = client.get("/api/calculation")
    assert r.status_code == 200
    assert r.json() == {"2026-01-05": {"status": "Ok", "sum": 3.0,
                                       "part": {"prj-a": 3.0}}}


def test_startseite_wird_ausgeliefert(client):
    r = client.get("/")
    assert r.status_code == 200 and "text/html" in r.headers["content-type"]


# --- Schreiben: update ---------------------------------------------------

def test_update_legt_neuen_eintrag_an(client):
    neu = {"id": "e3", "project": "prj-a", "date": "2026-01-06",
           "start": "09:00", "end": "10:00"}
    r = client.put("/api/update", json=neu)
    assert r.status_code == 200 and r.json() == "e3"
    assert schedule(client) == EINTRAEGE + [neu]


def test_update_ersetzt_eintrag_mit_gleicher_id(client):
    geaendert = {**EINTRAEGE[0], "start": "09:00", "end": "12:00"}
    client.put("/api/update", json=geaendert)
    liste = schedule(client)
    assert len(liste) == 2
    assert geaendert in liste
    assert EINTRAEGE[0] not in liste


def test_update_aendert_datum_verschieben_auf_anderen_tag(client):
    verschoben = {**EINTRAEGE[0], "date": "2026-01-07"}
    client.put("/api/update", json=verschoben)
    stat = client.get("/api/calculation").json()
    assert "2026-01-07" in stat and stat["2026-01-07"]["part"] == {"prj-a": 3.0}
    assert "prj-a" not in stat["2026-01-05"]["part"]


def test_update_persistiert_in_datei(client):
    client.put("/api/update", json={"id": "e9", "project": "prj-a",
               "date": "2026-01-08", "start": "08:00", "end": "09:00"})
    zeilen = Path("data/schedule.jsonl").read_text(encoding="utf-8").splitlines()
    assert len(zeilen) == 3
    assert json.loads(zeilen[-1])["id"] == "e9"


def test_update_unicode_bleibt_erhalten(client):
    client.put("/api/update", json={"id": "u", "project": "prj-ä",
               "date": "2026-01-08", "start": "08:00", "end": "09:00"})
    assert schedule(client)[-1]["project"] == "prj-ä"


def test_update_ohne_id_gibt_fehler(client):
    with pytest.raises(KeyError):
        client.put("/api/update", json={"project": "prj-a"})
    assert schedule(client) == EINTRAEGE   # nichts wurde verändert


# --- Schreiben: delete ---------------------------------------------------

def test_delete_entfernt_eintrag(client):
    r = client.get("/api/delete/e1")
    assert r.status_code == 200
    assert schedule(client) == [EINTRAEGE[1]]


def test_delete_unbekannte_id_aendert_nichts(client):
    r = client.get("/api/delete/gibtsnicht")
    assert r.status_code == 200
    assert schedule(client) == EINTRAEGE


# --- startstop -----------------------------------------------------------

def test_startstop_lesen(client):
    r = client.get("/api/startstop")
    assert r.json() == {"date": "2026-01-05", "start": "07:00", "stop": "--:--"}


def test_startstop_roundtrip(client):
    neu = {"date": "2026-01-06", "start": "08:15", "stop": "17:00"}
    assert client.put("/api/startstop", json=neu).status_code == 200
    assert client.get("/api/startstop").json() == neu


# --- Ablauf wie im Frontend ---------------------------------------------

def test_ablauf_anlegen_verschieben_loeschen(client):
    eintrag = {"id": "x1", "project": "prj-a", "date": "2026-01-06",
               "start": "08:00", "end": "10:00"}
    client.put("/api/update", json=eintrag)
    assert client.get("/api/calculation").json()["2026-01-06"]["sum"] == 2.0

    client.put("/api/update", json={**eintrag, "start": "08:30", "end": "10:30"})
    assert client.get("/api/calculation").json()["2026-01-06"]["sum"] == 2.0

    client.put("/api/update", json={**eintrag, "end": "11:30"})
    assert client.get("/api/calculation").json()["2026-01-06"]["sum"] == 3.5

    client.get("/api/delete/x1")
    assert "2026-01-06" not in client.get("/api/calculation").json()


def test_ueberschneidung_wird_in_calculation_als_failed_gemeldet(client):
    client.put("/api/update", json={"id": "k", "project": "prj-a",
               "date": "2026-01-05", "start": "10:00", "end": "11:30"})
    tag = client.get("/api/calculation").json()["2026-01-05"]
    assert tag["status"] == "Failed" and "message" in tag

"""Tests für die Regeln aus src/calculate.py."""
import pytest

from src.calculate import (
    adv_hours,
    calculate_statistic,
    get_duration,
    overlap,
    parse_time,
    split_dataset,
)


def block(project, start, end, date="2026-01-05", id=None):
    return {"id": id or f"{project}-{start}", "project": project,
            "date": date, "start": start, "end": end}


def stat(*bloecke):
    return calculate_statistic(list(bloecke))["2026-01-05"]


# --- Hilfsfunktionen ---------------------------------------------------

def test_parse_time_und_dauer():
    assert parse_time("08:30") == 510
    assert get_duration(block("a", "08:00", "11:30")) == 210


@pytest.mark.parametrize("wert", ["--:--", "abc", "8", "", None])
def test_parse_time_ungueltig(wert):
    with pytest.raises(ValueError):
        parse_time(wert)


@pytest.mark.parametrize("minuten,stunden", [
    (0, 0), (7, 0), (8, 0.25), (15, 0.25), (60, 1), (90, 1.5),
    (187, 3.0), (188, 3.25), (240, 4),
])
def test_adv_hours_viertelstunden(minuten, stunden):
    assert adv_hours(minuten) == stunden


def test_overlap():
    a = block("a", "08:00", "12:00")
    assert overlap(a, block("b", "10:00", "11:00")) == 60   # innen
    assert overlap(a, block("b", "11:00", "13:00")) == 60   # ragt hinaus
    assert overlap(a, block("b", "12:00", "13:00")) == 0    # angrenzend
    assert overlap(a, block("b", "13:00", "14:00")) == 0    # getrennt


# --- split_dataset -----------------------------------------------------

def test_split_leerer_tag():
    basis, teil = split_dataset([])
    assert basis is None and teil == []


def test_split_basis_ab_4_stunden():
    lang = block("prj-a", "08:00", "12:00")      # genau 4 h = Basis
    kurz = block("prj-b", "13:00", "16:59")      # 3:59 h = Teilblock
    basis, teil = split_dataset([kurz, lang])
    assert basis == lang and teil == [kurz]


# --- Statistik ---------------------------------------------------------

def test_nur_teilbloecke_ohne_basis():
    s = stat(block("prj-a", "08:00", "11:00"), block("prj-b", "12:00", "13:30"))
    assert s == {"status": "Ok", "sum": 4.5,
                 "part": {"prj-a": 3.0, "prj-b": 1.5}}


def test_pause_wird_von_basis_abgezogen():
    s = stat(block("prj-a", "08:00", "17:00"), block("break", "12:00", "13:00"))
    assert s["part"] == {"prj-a": 8.0}
    assert s["sum"] == 8.0


def test_anderes_projekt_in_basis_wird_abgezogen_und_gezaehlt():
    s = stat(block("prj-a", "08:00", "17:00"), block("prj-b", "10:00", "11:30"))
    assert s["part"] == {"prj-a": 7.5, "prj-b": 1.5}
    assert s["sum"] == 9.0


def test_teilblock_ragt_ueber_basis_hinaus():
    # nur die Überlappung (16:00-17:00) wird von der Basis abgezogen
    s = stat(block("uni", "07:00", "17:00"), block("prj-a", "16:00", "17:15"))
    assert s["part"] == {"prj-a": 1.25}


def test_teilblock_ragt_ueber_prj_basis_hinaus():
    s = stat(block("prj-a", "08:00", "17:00"), block("prj-b", "16:00", "18:00"))
    assert s["part"] == {"prj-a": 8.0, "prj-b": 2.0}


def test_nur_prj_projekte_zaehlen():
    s = stat(block("prj-a", "08:00", "09:00"), block("uni", "10:00", "12:00"),
             block("break", "12:00", "13:00"))
    assert s["part"] == {"prj-a": 1.0} and s["sum"] == 1.0


def test_minuten_werden_je_projekt_summiert_dann_gerundet():
    # 2 x 7 min = 14 min -> 0,25 h (einzeln gerundet wären es 0)
    s = stat(block("prj-a", "08:00", "08:07"), block("prj-a", "09:00", "09:07"))
    assert s["part"] == {"prj-a": 0.25}


def test_aneinandergrenzende_bloecke_sind_erlaubt():
    s = stat(block("prj-a", "08:00", "09:00"), block("prj-b", "09:00", "10:00"))
    assert s["status"] == "Ok"


def test_tage_getrennt_und_sortiert():
    data = [block("prj-a", "08:00", "09:00", date="2026-01-06"),
            block("prj-a", "08:00", "10:00", date="2026-01-05")]
    s = calculate_statistic(data)
    assert list(s) == ["2026-01-05", "2026-01-06"]
    assert s["2026-01-05"]["sum"] == 2.0 and s["2026-01-06"]["sum"] == 1.0


# --- Fehlerfälle: nur der betroffene Tag wird "Failed" ------------------

@pytest.mark.parametrize("bloecke,teil_der_meldung", [
    ([block("prj-a", "10:00", "09:00")], "end before start"),
    ([block("prj-a", "10:00", "10:00")], "end before start"),
    ([block("prj-a", "08:00", "10:00"), block("prj-b", "09:00", "11:00")],
     "union exists"),
    ([block("prj-a", "08:00", "13:00"), block("prj-b", "14:00", "19:00")],
     "mehr als ein Basisblock"),
    ([block("prj-a", "08:00", "17:00"), block("prj-a", "10:00", "11:00")],
     "same projects"),
    ([block("prj-a", "--:--", "11:00")], "ungültige Zeit"),
])
def test_fehler_markieren_tag_als_failed(bloecke, teil_der_meldung):
    s = stat(*bloecke)
    assert s["status"] == "Failed"
    assert teil_der_meldung in s["message"]


def test_fehler_betrifft_nur_den_eigenen_tag():
    data = [block("prj-a", "10:00", "09:00", date="2026-01-05"),
            block("prj-a", "08:00", "09:00", date="2026-01-06")]
    s = calculate_statistic(data)
    assert s["2026-01-05"]["status"] == "Failed"
    assert s["2026-01-06"]["status"] == "Ok"

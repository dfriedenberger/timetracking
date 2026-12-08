"""
Auswertung der erfassten Zeiten pro Tag.

Ein Eintrag ("Zeitblock") hat die Felder:
    id, project, date (YYYY-MM-DD), start (HH:MM), end (HH:MM)

Regeln
------
1. Basisblock
   Ein Eintrag mit mindestens 4 Stunden Dauer ist der Basisblock des Tages
   (z. B. der Arbeitstag in einem Projekt). Pro Tag darf es höchstens einen
   Basisblock geben. Alle kürzeren Einträge sind Teilblöcke.

2. Gültigkeit
   - Das Ende eines Blocks muss nach seinem Start liegen.
   - Teilblöcke dürfen sich untereinander nicht überschneiden.
     Aneinandergrenzende Blöcke (Ende = Start) sind erlaubt.
   - Ein Teilblock darf den Basisblock teilweise überragen
     (z. B. Basis bis 17:00, Teilblock 16:00-17:15).
   - Basisblock und Teilblöcke dürfen nicht dasselbe Projekt haben.
   Bei einer Verletzung wird der Tag mit Status "Failed" und einer
   Meldung ausgewiesen. Andere Tage sind davon nicht betroffen.

3. Minutenberechnung
   - Ein Teilblock zählt für sein eigenes Projekt.
   - Die Minuten, die er mit dem Basisblock überlappt, werden von der Basis
     abgezogen (z. B. Pause oder ein anderes Projekt mitten im Arbeitstag).
     Der Teil außerhalb der Basis wird nicht abgezogen.
   - Gibt es keinen Basisblock, zählen nur die Teilblöcke.

4. Statistik
   - Nur Projekte, deren ID mit "prj" beginnt, zählen zur Arbeitszeit.
     Alles andere (z. B. "break", "uni") wird nicht gewertet.
   - Die Minuten je Projekt werden auf Viertelstunden gerundet.
   - "sum" ist die Summe der gerundeten Projektstunden des Tages.
"""

BASIS_MINDESTDAUER = 4 * 60  # Minuten
PROJEKT_PRAEFIX = "prj"      # nur diese Projekte werden gewertet


def parse_time(zeit):
    """'HH:MM' -> Minuten seit Mitternacht."""
    try:
        stunde, minute = zeit.split(":")
        return int(stunde) * 60 + int(minute)
    except (ValueError, AttributeError) as e:
        raise ValueError(f"ungültige Zeit '{zeit}'") from e


def _bereich(block):
    """Liefert (start, ende) in Minuten und prüft, dass Ende nach Start liegt."""
    try:
        start = parse_time(block["start"])
        ende = parse_time(block["end"])
    except KeyError as e:
        raise ValueError(f"Feld {e} fehlt in {block}") from e
    if ende <= start:
        raise ValueError(f"end before start {block}")
    return start, ende


def get_duration(block):
    """Dauer eines Blocks in Minuten."""
    start, ende = _bereich(block)
    return ende - start


def split_dataset(bloecke):
    """
    Trennt die Blöcke eines Tages in (basis, teilbloecke) und validiert sie.
    Ohne Basisblock ist basis None.
    """
    basis = [b for b in bloecke if get_duration(b) >= BASIS_MINDESTDAUER]
    teil = [b for b in bloecke if get_duration(b) < BASIS_MINDESTDAUER]

    if len(basis) > 1:
        raise ValueError(f"mehr als ein Basisblock am Tag: {basis}")

    # Teilblöcke nach Start sortiert: es genügt, Nachbarn zu vergleichen.
    teil.sort(key=lambda b: _bereich(b))
    for a, b in zip(teil, teil[1:]):
        if _bereich(b)[0] < _bereich(a)[1]:
            raise ValueError(f"union exists between {a} and {b}")

    if basis:
        gemeinsam = {basis[0]["project"]} & {b["project"] for b in teil}
        if gemeinsam:
            raise ValueError(f"base and spent have same projects {gemeinsam}")

    return (basis[0] if basis else None), teil


def overlap(a, b):
    """Überlappung zweier Blöcke in Minuten (0, wenn sie sich nicht berühren)."""
    (as_, ae), (bs, be) = _bereich(a), _bereich(b)
    return max(0, min(ae, be) - max(as_, bs))


def calculate(basis, teil):
    """Minuten je Projekt für einen Tag."""
    minuten = {}
    if basis:
        minuten[basis["project"]] = get_duration(basis)
    for t in teil:
        dauer = get_duration(t)
        minuten[t["project"]] = minuten.get(t["project"], 0) + dauer
        if basis:
            minuten[basis["project"]] -= overlap(basis, t)
    return minuten


def adv_hours(minuten):
    """Minuten -> Stunden, gerundet auf Viertelstunden."""
    return round(minuten / 15) * 0.25


def calculate_statistic(data):
    """Statistik pro Tag: {datum: {"status", "sum", "part"} | {"status", "message"}}."""
    tage = {}
    for eintrag in data:
        tage.setdefault(eintrag["date"], []).append(eintrag)

    statistik = {}
    for tag in sorted(tage):
        try:
            basis, teil = split_dataset(tage[tag])
            minuten = calculate(basis, teil)
        except ValueError as e:
            statistik[tag] = {"status": "Failed", "message": str(e)}
            continue

        stat = {"status": "Ok", "sum": 0, "part": {}}
        for projekt, m in minuten.items():
            if projekt.startswith(PROJEKT_PRAEFIX):
                stunden = adv_hours(m)
                stat["part"][projekt] = stunden
                stat["sum"] += stunden
        statistik[tag] = stat
    return statistik

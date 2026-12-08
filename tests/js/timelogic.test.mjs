import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../../htdocs/js/timelogic.js";

const RANGE = { from: 6 * 60, to: 22 * 60 };
const e = (id, project, start, end, date = "2026-01-05") => ({ id, project, date, start, end });

test("parseTime / formatTime", () => {
  assert.equal(L.parseTime("08:30"), 510);
  assert.equal(L.parseTime("8:05"), 485);
  assert.equal(L.parseTime("24:00"), 1440);
  for (const bad of ["--:--", "", null, "25:00", "12:60", "abc"]) assert.equal(L.parseTime(bad), null);
  assert.equal(L.formatTime(510), "08:30");
  assert.equal(L.formatTime(0), "00:00");
});

test("snap rastet auf 15 Minuten", () => {
  assert.equal(L.snap(7), 0);
  assert.equal(L.snap(8), 15);
  assert.equal(L.snap(22), 15);
  assert.equal(L.snap(23), 30);
});

test("mondayOf: Woche beginnt montags, auch sonntags", () => {
  assert.equal(L.mondayOf(new Date(2026, 0, 5)), "2026-01-05"); // Montag
  assert.equal(L.mondayOf(new Date(2026, 0, 7)), "2026-01-05"); // Mittwoch
  assert.equal(L.mondayOf(new Date(2026, 0, 11)), "2026-01-05"); // Sonntag
  assert.equal(L.mondayOf(new Date(2026, 0, 12)), "2026-01-12");
});

test("weekDays / addDays über Monats- und Jahreswechsel", () => {
  assert.deepEqual(L.weekDays("2025-12-29"), [
    "2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04",
  ]);
  assert.equal(L.addDays("2026-03-01", -1), "2026-02-28");
});

test("isoWeek", () => {
  assert.equal(L.isoWeek("2026-01-05"), 2);
  assert.equal(L.isoWeek("2025-12-29"), 1);
  assert.equal(L.isoWeek("2021-01-03"), 53);
});

test("dayLabel", () => {
  assert.deepEqual(L.dayLabel("2026-01-05"), { weekday: "Mo", date: "5.1." });
});

test("visibleRange: Standard 6-22, erweitert um Einträge der Woche", () => {
  const days = L.weekDays("2026-01-05");
  assert.deepEqual(L.visibleRange([], days), RANGE);
  assert.deepEqual(L.visibleRange([e("a", "p", "07:00", "20:00")], days), RANGE);
  assert.deepEqual(
    L.visibleRange([e("a", "p", "05:30", "23:10")], days),
    { from: 5 * 60, to: 24 * 60 },
  );
  // Einträge anderer Wochen zählen nicht
  assert.deepEqual(L.visibleRange([e("a", "p", "03:00", "04:00", "2026-02-01")], days), RANGE);
});

test("moveEntry: Dauer bleibt, Verschiebung rastet ein", () => {
  const m = L.moveEntry(e("a", "p", "08:00", "10:00"), 38, RANGE);
  assert.equal(m.start, "08:45"); // 38 -> 45
  assert.equal(m.end, "10:45");
});

test("moveEntry: krumme Zeiten bleiben bei reinem Tageswechsel erhalten", () => {
  const m = L.moveEntry(e("a", "p", "07:26", "09:41"), 0, RANGE, "2026-01-06");
  assert.deepEqual([m.date, m.start, m.end], ["2026-01-06", "07:26", "09:41"]);
});

test("moveEntry: bleibt im sichtbaren Bereich", () => {
  const up = L.moveEntry(e("a", "p", "07:00", "09:00"), -600, RANGE);
  assert.deepEqual([up.start, up.end], ["06:00", "08:00"]);
  const down = L.moveEntry(e("a", "p", "19:00", "21:00"), 600, RANGE);
  assert.deepEqual([down.start, down.end], ["20:00", "22:00"]);
});

test("resizeEntry: Kanten, Mindestdauer 15 min, Grenzen", () => {
  const base = e("a", "p", "08:00", "10:00");
  assert.equal(L.resizeEntry(base, "end", 11 * 60 + 20, RANGE).end, "11:15");
  assert.equal(L.resizeEntry(base, "start", 7 * 60, RANGE).start, "07:00");
  assert.equal(L.resizeEntry(base, "end", 7 * 60, RANGE).end, "08:15"); // nicht vor Start
  assert.equal(L.resizeEntry(base, "start", 11 * 60, RANGE).start, "09:45"); // nicht hinter Ende
  assert.equal(L.resizeEntry(base, "end", 30 * 60, RANGE).end, "22:00");
  assert.equal(L.resizeEntry(base, "start", 0, RANGE).start, "06:00");
});

test("rangeFromDrag: Reihenfolge egal, Mindestdauer, Grenzen", () => {
  assert.deepEqual(L.rangeFromDrag(600, 540, RANGE), { start: "09:00", end: "10:00" });
  assert.deepEqual(L.rangeFromDrag(600, 601, RANGE), { start: "10:00", end: "10:15" });
  assert.deepEqual(L.rangeFromDrag(0, 5000, RANGE), { start: "06:00", end: "22:00" });
});

test("isBase ab genau 4 Stunden", () => {
  assert.equal(L.isBase(e("a", "p", "08:00", "12:00")), true);
  assert.equal(L.isBase(e("a", "p", "08:00", "11:59")), false);
});

// Dieselben Regeln wie src/calculate.py
test("validateDay: gültige Tage", () => {
  assert.equal(L.validateDay([]), null);
  assert.equal(L.validateDay([e("a", "prj-a", "08:00", "17:00"), e("b", "break", "12:00", "13:00")]), null);
  // Teilblock darf Basis überragen
  assert.equal(L.validateDay([e("a", "uni", "07:00", "17:00"), e("b", "prj-a", "16:00", "18:00")]), null);
  // aneinandergrenzend
  assert.equal(L.validateDay([e("a", "x", "08:00", "09:00"), e("b", "y", "09:00", "10:00")]), null);
});

test("validateDay: Fehlerfälle", () => {
  assert.match(L.validateDay([e("a", "p", "10:00", "09:00")]), /Ende/);
  assert.match(L.validateDay([e("a", "p", "10:00", "10:00")]), /Ende/);
  assert.match(L.validateDay([e("a", "p", "--:--", "10:00")]), /Ungültige Zeit/);
  assert.match(L.validateDay([e("a", "x", "08:00", "10:00"), e("b", "y", "09:00", "11:00")]), /Überschneidung/);
  assert.match(L.validateDay([e("a", "x", "06:00", "11:00"), e("b", "y", "12:00", "17:00")]), /nur einen Block/);
  assert.match(L.validateDay([e("a", "x", "08:00", "17:00"), e("b", "x", "10:00", "11:00")]), /dasselbe Projekt/);
});

test("validateChange: prüft nur den Zieltag und ersetzt per id", () => {
  const schedule = [e("a", "x", "08:00", "10:00"), e("b", "y", "12:00", "13:00"), e("c", "x", "08:00", "10:00", "2026-01-06")];
  // Verschieben von a auf b -> Überschneidung
  assert.match(L.validateChange(schedule, { ...schedule[0], start: "12:30", end: "13:30" }), /Überschneidung/);
  // Verschieben von a innerhalb des Tages (alte Position blockiert nicht)
  assert.equal(L.validateChange(schedule, { ...schedule[0], start: "09:00", end: "11:00" }), null);
  // Auf anderen Tag verschieben, dort frei
  assert.equal(L.validateChange(schedule, { ...schedule[1], date: "2026-01-07" }), null);
  // Neuer Eintrag
  assert.equal(L.validateChange(schedule, e("n", "z", "14:00", "15:00")), null);
});

test("validateChange: bereits fehlerhafter Tag blockiert nicht zusätzlich", () => {
  const kaputt = [e("a", "x", "08:00", "10:00"), e("b", "y", "09:00", "11:00")];
  assert.equal(L.validateChange(kaputt, { ...kaputt[0], start: "08:15" }), null);
});

test("zIndexFor: kürzere Blöcke liegen oben", () => {
  assert.ok(L.zIndexFor(e("a", "p", "08:00", "09:00")) > L.zIndexFor(e("b", "p", "08:00", "17:00")));
});

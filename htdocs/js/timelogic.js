/*
 * Reine Logik der Wochenansicht (kein DOM, kein Vue).
 * Wird im Browser und in den Node-Tests (tests/js) verwendet.
 *
 * Zeiten sind "HH:MM"-Strings, intern rechnen wir in Minuten seit Mitternacht.
 * Datumswerte sind "YYYY-MM-DD"-Strings (lokale Zeit).
 */

export const SNAP_MINUTES = 15;          // Raster beim Ziehen
export const BASE_MIN_DURATION = 4 * 60; // ab hier gilt ein Block als Basisblock (wie im Backend)
export const DEFAULT_RANGE = { from: 6 * 60, to: 22 * 60 };

const pad = (n) => String(n).padStart(2, "0");

// ---------------------------------------------------------------- Zeit

export function parseTime(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function formatTime(minutes) {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function snap(minutes, step = SNAP_MINUTES) {
  return Math.round(minutes / step) * step;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function durationOf(entry) {
  return parseTime(entry.end) - parseTime(entry.start);
}

export const isBase = (entry) => durationOf(entry) >= BASE_MIN_DURATION;

// --------------------------------------------------------------- Datum

export function parseDate(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function toYMD(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(ymd, days) {
  const d = parseDate(ymd);
  d.setDate(d.getDate() + days);
  return toYMD(d);
}

/** Montag der Woche, in der `date` liegt (Woche = Mo bis So). */
export function mondayOf(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toYMD(d);
}

export function weekDays(monday) {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

export function dayLabel(ymd) {
  const d = parseDate(ymd);
  return { weekday: WEEKDAYS[d.getDay()], date: `${d.getDate()}.${d.getMonth() + 1}.` };
}

/** Kalenderwoche nach ISO 8601. */
export function isoWeek(ymd) {
  const d = parseDate(ymd);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Donnerstag der Woche
  const week1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - week1) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

// ------------------------------------------------------- sichtbarer Bereich

/**
 * Sichtbarer Zeitbereich der Woche: mindestens 06:00-22:00,
 * wird auf volle Stunden erweitert, wenn Einträge außerhalb liegen.
 */
export function visibleRange(entries, days) {
  let from = DEFAULT_RANGE.from;
  let to = DEFAULT_RANGE.to;
  for (const e of entries) {
    if (!days.includes(e.date)) continue;
    const s = parseTime(e.start);
    const t = parseTime(e.end);
    if (s === null || t === null) continue;
    from = Math.min(from, Math.floor(s / 60) * 60);
    to = Math.max(to, Math.ceil(t / 60) * 60);
  }
  return { from, to };
}

// ------------------------------------------------------ Verschieben / Größe

/**
 * Verschiebt einen Eintrag um `deltaMinutes` (auf das Raster gerundet) und
 * optional auf einen anderen Tag. Die Dauer bleibt erhalten, der Block
 * bleibt im sichtbaren Bereich.
 */
export function moveEntry(entry, deltaMinutes, range, date = entry.date) {
  const duration = durationOf(entry);
  const start = clamp(
    parseTime(entry.start) + snap(deltaMinutes), // nur die Verschiebung rastet ein
    range.from,
    Math.max(range.from, range.to - duration),
  );
  return { ...entry, date, start: formatTime(start), end: formatTime(start + duration) };
}

/** Ändert Start oder Ende (`edge` = "start" | "end") auf `minutes`. */
export function resizeEntry(entry, edge, minutes, range) {
  const start = parseTime(entry.start);
  const end = parseTime(entry.end);
  const value = snap(minutes);
  if (edge === "start") {
    return { ...entry, start: formatTime(clamp(value, range.from, end - SNAP_MINUTES)) };
  }
  return { ...entry, end: formatTime(clamp(value, start + SNAP_MINUTES, range.to)) };
}

/** Neuer Eintrag aus einer Ziehbewegung im leeren Bereich (Minuten, beliebige Reihenfolge). */
export function rangeFromDrag(minutesA, minutesB, range) {
  let a = clamp(snap(Math.min(minutesA, minutesB)), range.from, range.to - SNAP_MINUTES);
  let b = clamp(snap(Math.max(minutesA, minutesB)), a + SNAP_MINUTES, range.to);
  return { start: formatTime(a), end: formatTime(b) };
}

// -------------------------------------------------------------- Validierung

/**
 * Prüft die Einträge EINES Tages nach denselben Regeln wie src/calculate.py.
 * Liefert eine Fehlermeldung oder null.
 */
export function validateDay(entries) {
  const items = [];
  for (const e of entries) {
    const start = parseTime(e.start);
    const end = parseTime(e.end);
    if (start === null || end === null) return `Ungültige Zeit bei ${e.project}`;
    if (end <= start) return "Das Ende muss nach dem Start liegen.";
    items.push({ e, start, end });
  }

  const base = items.filter((i) => i.end - i.start >= BASE_MIN_DURATION);
  const parts = items
    .filter((i) => i.end - i.start < BASE_MIN_DURATION)
    .sort((a, b) => a.start - b.start);

  if (base.length > 1) return "Es darf nur einen Block ab 4 Stunden pro Tag geben.";

  for (let i = 1; i < parts.length; i++) {
    if (parts[i].start < parts[i - 1].end) {
      return `Überschneidung: ${parts[i - 1].e.project} und ${parts[i].e.project}.`;
    }
  }

  if (base.length === 1) {
    const clash = parts.find((p) => p.e.project === base[0].e.project);
    if (clash) return `Basisblock und Teilblock haben dasselbe Projekt (${clash.e.project}).`;
  }
  return null;
}

/**
 * Prüft, ob `changed` (neu oder geändert) im Zeitplan zulässig ist.
 * Ein Tag, der schon vorher fehlerhaft war, blockiert nicht zusätzlich.
 */
export function validateChange(schedule, changed) {
  const sameDay = (e) => e.date === changed.date;
  const before = schedule.filter((e) => sameDay(e));
  const after = [...before.filter((e) => e.id !== changed.id), changed];
  const error = validateDay(after);
  if (error && validateDay(before) === null) return error;
  return null;
}

// ------------------------------------------------------------------ Layout

export const pxPerMinute = (range, heightPx) => heightPx / (range.to - range.from);

/** Stapelreihenfolge: längere Blöcke liegen unten, kürzere oben. */
export function zIndexFor(entry) {
  return 1000 - Math.min(999, Math.max(0, durationOf(entry)));
}

export function randomId() {
  return "x" + Math.floor(Math.random() * 1e9);
}

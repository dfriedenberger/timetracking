/*
 * Ende-zu-Ende-Test der Wochenansicht: echter Server, echter Browser.
 * Daten liegen in einem temporären Ordner, die echten Daten bleiben unberührt.
 *
 * Start:  cd tests/e2e && npm install && npm test
 * Optional: E2E_BROWSER=msedge, E2E_PYTHON=/pfad/zu/python
 */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const REPO = resolve(fileURLToPath(import.meta.url), "../../..");
const PORT = 8100 + Math.floor(Math.random() * 800);
const BASE = `http://127.0.0.1:${PORT}`;
const PYTHON = process.env.E2E_PYTHON ?? (existsSync(join(REPO, ".venv/bin/python")) ? join(REPO, ".venv/bin/python") : "python3");

// Mittwoch, 7. Januar 2026 -> Woche Mo 5.1. bis So 11.1.
const NOW = new Date(2026, 0, 7, 12, 0, 0);

const PROJECTS = [
  { id: "prj-a", name: "Projekt A", color: "yellow" },
  { id: "prj-b", name: "Projekt B", color: "blue" },
  { id: "break", name: "Pause", color: "orange" },
];
const SCHEDULE = [
  { id: "a1", project: "prj-a", date: "2026-01-05", start: "08:00", end: "17:00" },
  { id: "p1", project: "break", date: "2026-01-05", start: "12:00", end: "13:00" },
];

let server, browser, page;

const api = (path, init) => fetch(BASE + path, init).then((r) => r.json());
const schedule = () => api("/api/schedule");
const byId = async (id) => (await schedule()).find((e) => e.id === id);

before(async () => {
  const dir = mkdtempSync(join(tmpdir(), "tt-e2e-"));
  mkdirSync(join(dir, "data"));
  writeFileSync(join(dir, "data/projects.json"), JSON.stringify(PROJECTS));
  writeFileSync(join(dir, "data/schedule.jsonl"), SCHEDULE.map((e) => JSON.stringify(e)).join("\n") + "\n");
  writeFileSync(join(dir, "data/startstop.json"), JSON.stringify({ date: "", start: "--:--", stop: "--:--" }));
  symlinkSync(join(REPO, "htdocs"), join(dir, "htdocs"));

  server = spawn(PYTHON, ["-c",
    `import sys; sys.path.insert(0, ${JSON.stringify(REPO)}); import uvicorn, server; uvicorn.run(server.app, host="127.0.0.1", port=${PORT}, log_level="warning")`,
  ], { cwd: dir, stdio: "inherit" });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/health")).ok) break; } catch { /* noch nicht bereit */ }
    await new Promise((r) => setTimeout(r, 200));
  }

  browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? "chrome" });
  page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await page.clock.install({ time: NOW });
  await page.goto(BASE + "/");
  await page.waitForSelector(".week .entry");
});

after(async () => {
  await browser?.close();
  server?.kill();
});

const block = (project) => page.locator(".entry", { hasText: project }).first();

async function drag(from, to, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}
const center = (b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

test("zeigt Woche, Einträge und Tagessumme", async () => {
  assert.equal(await page.locator(".day").count(), 7);
  assert.equal(await page.locator(".day.today .weekday").innerText(), "Mi");
  assert.equal(await page.locator(".entry").count(), 2);
  assert.match(await page.locator(".day .badge").first().innerText(), /8 h/);
});

test("Drag: Pause auf Dienstag und 1 Stunde später verschieben", async () => {
  const b = await block("Pause").boundingBox();
  const tue = await page.locator(".day-body").nth(1).boundingBox();
  await drag(center(b), { x: tue.x + tue.width / 2, y: center(b).y + 48 });
  await page.waitForFunction(() => document.querySelectorAll(".day")[1].querySelector(".entry"));
  const p = await byId("p1");
  assert.deepEqual([p.date, p.start, p.end], ["2026-01-06", "13:00", "14:00"]);
});

test("Drag an der unteren Kante ändert das Ende", async () => {
  const b = await block("Pause").boundingBox();
  await drag({ x: b.x + b.width / 2, y: b.y + b.height - 2 }, { x: b.x + b.width / 2, y: b.y + b.height - 2 + 24 });
  await page.waitForTimeout(300);
  assert.equal((await byId("p1")).end, "14:30");
});

test("Drag an der oberen Kante ändert den Start", async () => {
  const b = await block("Pause").boundingBox();
  await drag({ x: b.x + b.width / 2, y: b.y + 2 }, { x: b.x + b.width / 2, y: b.y + 2 - 24 });
  await page.waitForTimeout(300);
  assert.equal((await byId("p1")).start, "12:30");
});

test("Leeren Bereich aufziehen legt über den Dialog einen Eintrag an", async () => {
  const wed = await page.locator(".day-body").nth(2).boundingBox();
  await drag({ x: wed.x + 40, y: wed.y + 96 }, { x: wed.x + 40, y: wed.y + 192 }, 6);
  await page.waitForSelector("dialog[open]");
  assert.equal(await page.locator("dialog input[type=time]").nth(0).inputValue(), "08:00");
  assert.equal(await page.locator("dialog input[type=time]").nth(1).inputValue(), "10:00");
  await page.locator("dialog select").selectOption("prj-b");
  await page.click("dialog button[type=submit]");
  await page.waitForSelector("dialog", { state: "hidden" });
  const created = (await schedule()).find((e) => e.date === "2026-01-07");
  assert.deepEqual([created.project, created.start, created.end], ["prj-b", "08:00", "10:00"]);
});

test("Ungültiger Drop (Überschneidung) wird abgelehnt und nichts gespeichert", async () => {
  const before = JSON.stringify(await schedule());
  const b = await block("Projekt B").boundingBox();
  const tue = await page.locator(".day-body").nth(1).boundingBox();
  // Pause liegt Di 12:30-14:30; Ziel: Projekt B (2 h) mittig darauf
  await drag(center(b), { x: tue.x + tue.width / 2, y: tue.y + (13 * 60 - 360) * 0.8 });
  await page.waitForTimeout(300);
  assert.equal(JSON.stringify(await schedule()), before);
  assert.ok((await page.locator(".toast.error").count()) > 0);
});

test("Esc bricht einen Drag ab", async () => {
  const before = JSON.stringify(await schedule());
  const b = await block("Projekt B").boundingBox();
  await page.mouse.move(center(b).x, center(b).y);
  await page.mouse.down();
  await page.mouse.move(center(b).x, center(b).y + 100, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(JSON.stringify(await schedule()), before);
});

test("Tastatur: Pfeil runter verschiebt um 15 Minuten", async () => {
  await block("Projekt B").focus();
  await page.keyboard.press("ArrowDown");
  await page.waitForTimeout(300);
  const e = (await schedule()).find((x) => x.project === "prj-b");
  assert.deepEqual([e.start, e.end], ["08:15", "10:15"]);
});

test("Klick öffnet Dialog, Ändern und Entfernen funktionieren", async () => {
  await block("Projekt B").click();
  await page.waitForSelector("dialog[open]");
  await page.locator("dialog input[type=time]").nth(1).fill("11:00");
  await page.click("dialog button[type=submit]");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal((await schedule()).find((x) => x.project === "prj-b").end, "11:00");

  await block("Projekt B").click();
  await page.waitForSelector("dialog[open]");
  await page.click("dialog .btn.danger");
  await page.waitForSelector("dialog", { state: "hidden" });
  assert.equal((await schedule()).find((x) => x.project === "prj-b"), undefined);
});

test("Wochenwechsel und Heute", async () => {
  await page.getByRole("button", { name: "Nächste Woche" }).click();
  assert.equal(await page.locator(".entry").count(), 0);
  await page.getByRole("button", { name: "Vorherige Woche" }).click();
  assert.equal(await page.locator(".entry").count(), 2);
  await page.getByRole("button", { name: "Vorherige Woche" }).click();
  await page.getByRole("button", { name: "Heute" }).click();
  assert.equal(await page.locator(".day.today").count(), 1);
});

test("Start/Stop wird gespeichert", async () => {
  await page.getByTitle("Arbeitsbeginn jetzt erfassen").click();
  await page.waitForTimeout(300);
  const s = await api("/api/startstop");
  assert.equal(s.date, "2026-01-07");
  assert.match(s.start, /^\d\d:\d\d$/);
});

import { computed, createApp, onMounted, ref } from "vue";
import { api } from "./api.js";
import * as L from "./timelogic.js";
import WeekGrid from "./components/week-grid.js";
import EntryDialog from "./components/entry-dialog.js";

const NO_TIME = "--:--";

// Schnellauswahl im Dialog für neue Einträge (nur, wenn das Projekt existiert).
const PRESETS = [
  { project: "break", start: "12:00", end: "13:00" },
  { project: "spanish", start: "14:00", end: "15:00" },
];
const DAY_PROJECT = "prj-stk"; // bekommt Start/Stop des Tages als Zeitraum

const nowText = () => L.formatTime(new Date().getHours() * 60 + new Date().getMinutes());

const App = {
  components: { WeekGrid, EntryDialog },

  setup() {
    const projects = ref([]);
    const schedule = ref([]);
    const stats = ref({});
    const startstop = ref({ date: "", start: NO_TIME, stop: NO_TIME });
    const monday = ref(L.mondayOf());
    const dialog = ref({ entry: null, isNew: false });
    const toasts = ref([]);
    const loading = ref(true);
    const theme = ref(localStorage.getItem("theme") || "auto");

    const today = L.toYMD(new Date());
    const days = computed(() => L.weekDays(monday.value));
    const range = computed(() => L.visibleRange(schedule.value, days.value));

    const weekLabel = computed(() => {
      const first = L.parseDate(days.value[0]);
      const last = L.parseDate(days.value[6]);
      const fmt = (d, opts) => d.toLocaleDateString("de-DE", opts);
      return `KW ${L.isoWeek(monday.value)} · ${fmt(first, { day: "numeric", month: "short" })} – ${fmt(last, { day: "numeric", month: "short", year: "numeric" })}`;
    });

    const weekSum = computed(() => {
      const sum = days.value.reduce((acc, d) => acc + (stats.value[d]?.sum ?? 0), 0);
      return sum.toLocaleString("de-DE", { maximumFractionDigits: 2 });
    });

    const todayTimes = computed(() =>
      startstop.value.date === today
        ? startstop.value
        : { date: today, start: NO_TIME, stop: NO_TIME },
    );

    const presets = computed(() => {
      const known = new Set(projects.value.map((p) => p.id));
      const list = PRESETS.filter((p) => known.has(p.project));
      if (known.has(DAY_PROJECT)) {
        const { start, stop } = todayTimes.value;
        list.unshift({
          project: DAY_PROJECT,
          start: start === NO_TIME ? "08:00" : start,
          end: stop === NO_TIME ? "17:00" : stop,
        });
      }
      return list;
    });

    // ------------------------------------------------------------ Meldungen
    function toast(message, kind = "error") {
      const item = { id: Math.random(), message, kind };
      toasts.value.push(item);
      setTimeout(() => (toasts.value = toasts.value.filter((t) => t !== item)), 5000);
    }

    // ---------------------------------------------------------------- Laden
    async function refreshStats() {
      stats.value = await api.calculation();
    }

    onMounted(async () => {
      try {
        [projects.value, schedule.value, startstop.value] = await Promise.all([
          api.projects(),
          api.schedule(),
          api.startstop().catch(() => startstop.value),
        ]);
        await refreshStats();
      } catch (e) {
        toast(`Daten konnten nicht geladen werden: ${e.message}`);
      } finally {
        loading.value = false;
      }
    });

    // ------------------------------------------------------------- Speichern
    // Optimistisch: erst anzeigen, dann senden. Bei Fehler wird zurückgesetzt.
    async function saveEntry(entry) {
      const before = schedule.value;
      schedule.value = [...before.filter((e) => e.id !== entry.id), entry];
      try {
        await api.update(entry);
        await refreshStats();
        return true;
      } catch (e) {
        schedule.value = before;
        toast(`Speichern fehlgeschlagen: ${e.message}`);
        return false;
      }
    }

    async function removeEntry(id) {
      const before = schedule.value;
      schedule.value = before.filter((e) => e.id !== id);
      try {
        await api.remove(id);
        await refreshStats();
        return true;
      } catch (e) {
        schedule.value = before;
        toast(`Löschen fehlgeschlagen: ${e.message}`);
        return false;
      }
    }

    // --------------------------------------------------------------- Dialog
    const closeDialog = () => (dialog.value = { entry: null, isNew: false });

    function openExisting(entry) {
      dialog.value = { entry: { ...entry }, isNew: false };
    }

    function openNew(partial) {
      dialog.value = {
        entry: { id: L.randomId(), project: projects.value[0]?.id ?? "", ...partial },
        isNew: true,
      };
    }

    async function onDialogSave(entry) {
      if (await saveEntry(entry)) closeDialog();
    }

    async function onDialogRemove(id) {
      if (await removeEntry(id)) closeDialog();
    }

    async function onKeyboardRemove(entry) {
      if (window.confirm(`„${entry.project} ${entry.start}–${entry.end}“ entfernen?`)) {
        await removeEntry(entry.id);
      }
    }

    // ----------------------------------------------------------------- Woche
    const shiftWeek = (n) => (monday.value = L.addDays(monday.value, 7 * n));
    const thisWeek = () => (monday.value = L.mondayOf());

    // ------------------------------------------------------------ Start/Stop
    async function mark(field) {
      const value = { ...todayTimes.value, date: today, [field]: nowText() };
      const before = startstop.value;
      startstop.value = value;
      try {
        await api.saveStartstop(value);
      } catch (e) {
        startstop.value = before;
        toast(`Speichern fehlgeschlagen: ${e.message}`);
      }
    }

    // ------------------------------------------------------------------ Theme
    function applyTheme() {
      const root = document.documentElement;
      if (theme.value === "auto") root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", theme.value);
    }
    applyTheme();
    function toggleTheme() {
      const dark = matchMedia("(prefers-color-scheme: dark)").matches;
      const current = theme.value === "auto" ? (dark ? "dark" : "light") : theme.value;
      theme.value = current === "dark" ? "light" : "dark";
      localStorage.setItem("theme", theme.value);
      applyTheme();
    }

    return {
      projects, schedule, stats, days, range, today, weekLabel, weekSum, loading,
      dialog, presets, toasts, todayTimes, theme,
      saveEntry, toast, openExisting, openNew, closeDialog,
      onDialogSave, onDialogRemove, onKeyboardRemove,
      shiftWeek, thisWeek, mark, toggleTheme, NO_TIME,
    };
  },

  template: `
  <div class="app">
    <header class="toolbar">
      <h1>Stundenprotokollierung</h1>

      <div class="group" role="group" aria-label="Woche wählen">
        <button class="btn icon" @click="shiftWeek(-1)" title="Vorherige Woche" aria-label="Vorherige Woche">
          <i class="bi bi-caret-left-fill"></i></button>
        <button class="btn" @click="thisWeek()" title="Zur aktuellen Woche">
          <i class="bi bi-calendar-event-fill"></i> Heute</button>
        <button class="btn icon" @click="shiftWeek(1)" title="Nächste Woche" aria-label="Nächste Woche">
          <i class="bi bi-caret-right-fill"></i></button>
      </div>

      <div class="week-label">
        <strong>{{ weekLabel }}</strong>
        <span class="muted">Summe {{ weekSum }} h</span>
      </div>

      <span class="spacer"></span>

      <div class="group" role="group" aria-label="Arbeitstag">
        <button class="btn" @click="mark('start')" title="Arbeitsbeginn jetzt erfassen">
          <i class="bi bi-play-circle-fill"></i> {{ todayTimes.start }}</button>
        <button class="btn" @click="mark('stop')" title="Arbeitsende jetzt erfassen">
          <i class="bi bi-stop-circle-fill"></i> {{ todayTimes.stop }}</button>
      </div>

      <button class="btn icon" @click="toggleTheme()" title="Hell/Dunkel umschalten" aria-label="Hell/Dunkel umschalten">
        <i class="bi bi-circle-half"></i></button>
    </header>

    <main>
      <p v-if="loading" class="muted">Lade …</p>
      <week-grid v-else
        :days="days" :entries="schedule" :projects="projects" :range="range"
        :stats="stats" :today="today"
        @change="saveEntry"
        @create="openNew"
        @open="openExisting"
        @remove="onKeyboardRemove"
        @reject="toast($event)" />
      <p class="hint muted">
        Ziehen zum Verschieben, Kanten ziehen zum Ändern der Dauer, leeren Bereich ziehen für einen neuen Eintrag.
      </p>
    </main>

    <entry-dialog
      :entry="dialog.entry" :is-new="dialog.isNew"
      :projects="projects" :schedule="schedule" :presets="presets"
      @save="onDialogSave" @remove="onDialogRemove" @close="closeDialog" />

    <div class="toasts" aria-live="polite">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="t.kind">{{ t.message }}</div>
    </div>
  </div>`,
};

createApp(App).mount("#app");

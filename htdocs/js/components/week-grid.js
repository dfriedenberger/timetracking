/*
 * Wochenraster mit Drag and Drop.
 *
 * Interaktionen (Maus, Stift, Touch über Pointer Events):
 *  - Block ziehen:            verschieben, auch auf einen anderen Tag
 *  - obere/untere Kante:      Start bzw. Ende ändern
 *  - leeren Bereich ziehen:   neuen Eintrag mit diesem Zeitraum anlegen
 *  - Klick auf Block / leer:  Dialog öffnen
 *  - Tastatur am Block:       Enter = öffnen, Pfeil hoch/runter = 15 min verschieben,
 *                             Pfeil links/rechts = anderer Tag,
 *                             Umschalt + Pfeil = Ende ändern, Entf = löschen
 *  - Esc beim Ziehen:         abbrechen
 */
import { computed, onBeforeUnmount, ref } from "vue";
import * as L from "../timelogic.js";

const HOUR_PX = 48;
const PX_PER_MIN = HOUR_PX / 60;
const DRAG_THRESHOLD_PX = 4;

const hours = (minutes) =>
  (minutes / 60).toLocaleString("de-DE", { maximumFractionDigits: 2 });

export default {
  name: "WeekGrid",
  props: {
    days: { type: Array, required: true },
    entries: { type: Array, required: true },
    projects: { type: Array, required: true },
    range: { type: Object, required: true },
    stats: { type: Object, required: true },
    today: { type: String, required: true },
  },
  emits: ["change", "create", "open", "remove", "reject"],

  setup(props, { emit }) {
    const bodies = [];          // DOM-Elemente der Tagesspalten
    const drag = ref(null);

    const projectById = computed(() => new Map(props.projects.map((p) => [p.id, p])));
    const hourMarks = computed(() => {
      const marks = [];
      for (let m = props.range.from; m <= props.range.to; m += 60) marks.push(m);
      return marks;
    });
    const bodyHeight = computed(() => (props.range.to - props.range.from) * PX_PER_MIN);

    // Einträge je Tag; der gerade gezogene Eintrag wird durch seinen Entwurf ersetzt.
    const byDay = computed(() => {
      const d = drag.value;
      let list = props.entries;
      if (d?.moved && d.mode !== "create") {
        list = list.map((e) => (e.id === d.entry.id ? d.draft : e));
      }
      const map = Object.fromEntries(props.days.map((day) => [day, []]));
      for (const e of list) map[e.date]?.push(e);
      return map;
    });

    // ------------------------------------------------------------ Darstellung
    const color = (e) => projectById.value.get(e.project)?.color ?? "gray";
    const label = (e) => projectById.value.get(e.project)?.name ?? e.project;

    function entryStyle(e) {
      const start = L.parseTime(e.start);
      const end = L.parseTime(e.end);
      return {
        top: `${(start - props.range.from) * PX_PER_MIN}px`,
        height: `${Math.max(10, (end - start) * PX_PER_MIN)}px`,
        zIndex: L.zIndexFor(e),
      };
    }

    function entryClasses(e) {
      const d = drag.value;
      const active = d?.moved && d.entry?.id === e.id;
      return [
        `c-${color(e)}`,
        {
          base: L.isBase(e),
          compact: L.durationOf(e) < 45,
          dragging: active,
          invalid: active && d.error,
        },
      ];
    }

    const timeText = (e) => `${e.start}–${e.end}`;

    function dayStat(day) {
      const s = props.stats[day];
      if (!s) return null;
      if (s.status !== "Ok") return { failed: true, message: s.message };
      return {
        failed: false,
        sum: hours(s.sum * 60),
        parts: Object.entries(s.part).map(([id, h]) => ({
          id,
          name: projectById.value.get(id)?.name ?? id,
          color: projectById.value.get(id)?.color ?? "gray",
          hours: hours(h * 60),
        })),
      };
    }

    const nowMinutes = ref(new Date().getHours() * 60 + new Date().getMinutes());
    const timer = setInterval(() => {
      const n = new Date();
      nowMinutes.value = n.getHours() * 60 + n.getMinutes();
    }, 60000);
    onBeforeUnmount(() => clearInterval(timer));

    const showNow = computed(
      () => nowMinutes.value >= props.range.from && nowMinutes.value <= props.range.to,
    );

    // ------------------------------------------------------- Zeigerverarbeitung
    function minutesAt(ev, dayIndex) {
      const rect = bodies[dayIndex].getBoundingClientRect();
      return props.range.from + (ev.clientY - rect.top) / PX_PER_MIN;
    }

    function dayIndexAt(clientX) {
      for (let i = 0; i < bodies.length; i++) {
        const r = bodies[i].getBoundingClientRect();
        if (clientX < r.right) return i;
      }
      return bodies.length - 1;
    }

    function start(ev, state) {
      if (ev.button !== 0) return;
      ev.preventDefault();
      drag.value = {
        moved: false,
        error: null,
        startX: ev.clientX,
        startY: ev.clientY,
        draft: state.entry ? { ...state.entry } : null,
        ...state,
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", onKey);
    }

    function stop() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey);
      drag.value = null;
    }
    onBeforeUnmount(stop);

    const cancel = () => stop();
    const onKey = (ev) => {
      if (ev.key === "Escape") cancel();
    };

    function onEntryDown(ev, entry, mode) {
      start(ev, { mode, entry });
    }

    function onBodyDown(ev, dayIndex) {
      const anchor = minutesAt(ev, dayIndex);
      start(ev, { mode: "create", dayIndex, anchor, draft: null });
    }

    function onMove(ev) {
      const d = drag.value;
      if (!d) return;
      if (
        !d.moved &&
        Math.hypot(ev.clientX - d.startX, ev.clientY - d.startY) < DRAG_THRESHOLD_PX
      ) {
        return;
      }
      d.moved = true;

      if (d.mode === "move") {
        const delta = (ev.clientY - d.startY) / PX_PER_MIN;
        d.draft = L.moveEntry(d.entry, delta, props.range, props.days[dayIndexAt(ev.clientX)]);
      } else if (d.mode === "create") {
        d.draft = L.rangeFromDrag(d.anchor, minutesAt(ev, d.dayIndex), props.range);
      } else {
        const index = props.days.indexOf(d.entry.date);
        const edge = d.mode === "resize-start" ? "start" : "end";
        d.draft = L.resizeEntry(d.entry, edge, minutesAt(ev, index), props.range);
      }
      if (d.mode !== "create") d.error = L.validateChange(props.entries, d.draft);
    }

    function onUp() {
      const d = drag.value;
      stop();
      if (!d) return;

      if (d.mode === "create") {
        const date = props.days[d.dayIndex];
        if (d.moved) return emit("create", { date, ...d.draft });
        // einfacher Klick: eine Stunde ab dem angeklickten Zeitpunkt
        const from = L.clamp(
          Math.floor(d.anchor / L.SNAP_MINUTES) * L.SNAP_MINUTES,
          props.range.from,
          props.range.to - 60,
        );
        return emit("create", {
          date,
          start: L.formatTime(from),
          end: L.formatTime(from + 60),
        });
      }
      if (!d.moved) return emit("open", d.entry);
      if (d.error) return emit("reject", d.error);
      const same = ["date", "start", "end"].every((k) => d.draft[k] === d.entry[k]);
      if (!same) emit("change", d.draft);
    }

    // ----------------------------------------------------------------- Tastatur
    function onEntryKey(ev, entry) {
      const step = L.SNAP_MINUTES;
      const key = ev.key;
      if (key === "Enter" || key === " ") {
        ev.preventDefault();
        return emit("open", entry);
      }
      if (key === "Delete" || key === "Backspace") {
        ev.preventDefault();
        return emit("remove", entry);
      }
      const vertical = { ArrowUp: -step, ArrowDown: step }[key];
      const horizontal = { ArrowLeft: -1, ArrowRight: 1 }[key];
      if (vertical === undefined && horizontal === undefined) return;
      ev.preventDefault();

      let changed;
      if (vertical !== undefined && ev.shiftKey) {
        changed = L.resizeEntry(entry, "end", L.parseTime(entry.end) + vertical, props.range);
      } else if (vertical !== undefined) {
        changed = L.moveEntry(entry, vertical, props.range);
      } else {
        const index = props.days.indexOf(entry.date) + horizontal;
        if (index < 0 || index >= props.days.length) return;
        changed = L.moveEntry(entry, 0, props.range, props.days[index]);
      }
      const error = L.validateChange(props.entries, changed);
      if (error) return emit("reject", error);
      emit("change", changed);
    }

    return {
      bodies, drag, hourMarks, bodyHeight, byDay, showNow, nowMinutes,
      entryStyle, entryClasses, label, timeText, dayStat, onEntryDown, onBodyDown,
      onEntryKey, hourPx: HOUR_PX, pxPerMin: PX_PER_MIN, L,
      dayLabel: L.dayLabel, formatTime: L.formatTime,
    };
  },

  template: `
  <div class="week" :class="{ dragging: drag && drag.moved }" role="grid" aria-label="Wochenansicht">
    <div class="axis">
      <div class="head"></div>
      <div class="day-sum"></div>
      <div class="axis-body" :style="{ height: bodyHeight + 'px' }">
        <span v-for="m in hourMarks" :key="m" class="tick"
              :style="{ top: (m - range.from) * pxPerMin + 'px' }">{{ formatTime(m) }}</span>
      </div>
    </div>

    <section v-for="(day, i) in days" :key="day" class="day" :class="{ today: day === today }">
      <header class="head">
        <span class="weekday">{{ dayLabel(day).weekday }}</span>
        <span class="date">{{ dayLabel(day).date }}</span>
        <span v-if="dayStat(day)?.failed" class="badge error" :title="dayStat(day).message">
          <i class="bi bi-exclamation-triangle-fill"></i> Fehler
        </span>
        <span v-else-if="dayStat(day)" class="badge">{{ dayStat(day).sum }} h</span>
      </header>

      <div class="day-sum">
        <template v-if="dayStat(day) && !dayStat(day).failed">
          <div v-for="p in dayStat(day).parts" :key="p.id" class="part" :class="'c-' + p.color">
            <span class="dot"></span><span class="name">{{ p.name }}</span><strong>{{ p.hours }} h</strong>
          </div>
        </template>
        <span v-else-if="dayStat(day)" class="error-text">{{ dayStat(day).message }}</span>
      </div>

      <div class="day-body" :ref="el => { if (el) bodies[i] = el }"
           :style="{ height: bodyHeight + 'px', '--hour': hourPx + 'px' }"
           @pointerdown="onBodyDown($event, i)">
        <div v-if="day === today && showNow" class="now"
             :style="{ top: (nowMinutes - range.from) * pxPerMin + 'px' }"></div>

        <div v-for="e in byDay[day]" :key="e.id" class="entry"
             :class="entryClasses(e)" :style="entryStyle(e)"
             tabindex="0" role="button"
             :aria-label="label(e) + ', ' + timeText(e)"
             @pointerdown.stop="onEntryDown($event, e, 'move')"
             @keydown="onEntryKey($event, e)">
          <div class="handle top" @pointerdown.stop="onEntryDown($event, e, 'resize-start')"></div>
          <div class="entry-text">
            <strong>{{ label(e) }}</strong>
            <span class="time">{{ timeText(e) }}</span>
          </div>
          <div class="handle bottom" @pointerdown.stop="onEntryDown($event, e, 'resize-end')"></div>
        </div>

        <div v-if="drag && drag.mode === 'create' && drag.moved && drag.dayIndex === i"
             class="entry draft c-gray"
             :style="entryStyle(drag.draft)">
          <div class="entry-text"><span class="time">{{ timeText(drag.draft) }}</span></div>
        </div>
      </div>

    </section>
  </div>`,
};

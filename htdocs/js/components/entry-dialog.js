/* Dialog zum Anlegen und Bearbeiten eines Eintrags (natives <dialog>-Element). */
import { nextTick, reactive, ref, watch } from "vue";
import * as L from "../timelogic.js";

export default {
  name: "EntryDialog",
  props: {
    entry: { type: Object, default: null },   // null = geschlossen
    isNew: { type: Boolean, default: false },
    projects: { type: Array, required: true },
    schedule: { type: Array, required: true },
    presets: { type: Array, default: () => [] },
  },
  emits: ["save", "remove", "close"],

  setup(props, { emit }) {
    const dialog = ref(null);
    const error = ref("");
    const form = reactive({ id: "", project: "", date: "", start: "", end: "" });

    watch(
      () => props.entry,
      async (entry) => {
        if (entry) {
          Object.assign(form, {
            id: entry.id,
            project: entry.project,
            date: entry.date,
            start: entry.start,
            end: entry.end,
          });
          error.value = "";
          if (!dialog.value.open) dialog.value.showModal();
          await nextTick();
          dialog.value.querySelector("select")?.focus();
        } else if (dialog.value?.open) {
          dialog.value.close();
        }
      },
      { flush: "post" },
    );

    function submit(values = form) {
      const entry = { ...form, ...values };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
        error.value = "Bitte ein gültiges Datum angeben.";
        return;
      }
      const message =
        L.parseTime(entry.start) === null || L.parseTime(entry.end) === null
          ? "Bitte Start und Ende als HH:MM angeben."
          : L.validateChange(props.schedule, entry);
      if (message) {
        error.value = message;
        return;
      }
      emit("save", entry);
    }

    const usePreset = (p) => submit({ project: p.project, start: p.start, end: p.end });
    const nameOf = (id) => props.projects.find((p) => p.id === id)?.name ?? id;

    return { dialog, form, error, submit, usePreset, nameOf, emit };
  },

  template: `
  <dialog ref="dialog" class="dialog" @close="emit('close')" aria-labelledby="dialog-title">
    <form @submit.prevent="submit()" novalidate>
      <h2 id="dialog-title">{{ isNew ? 'Neuer Eintrag' : 'Eintrag bearbeiten' }}</h2>

      <label>Projekt
        <select v-model="form.project">
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <label>Datum
        <input type="date" v-model="form.date" required>
      </label>
      <div class="row">
        <label>Start <input type="time" v-model="form.start" required></label>
        <label>Ende <input type="time" v-model="form.end" required></label>
      </div>

      <p v-if="error" class="error-text" role="alert">{{ error }}</p>

      <div v-if="isNew && presets.length" class="presets">
        <span class="muted">Schnellauswahl</span>
        <button v-for="p in presets" :key="p.project + p.start" type="button"
                class="btn small" @click="usePreset(p)">
          {{ nameOf(p.project) }} {{ p.start }}–{{ p.end }}
        </button>
      </div>

      <div class="actions">
        <button v-if="!isNew" type="button" class="btn danger" @click="emit('remove', form.id)">
          <i class="bi bi-trash-fill"></i> Entfernen
        </button>
        <span class="spacer"></span>
        <button type="button" class="btn" @click="emit('close')">Abbrechen</button>
        <button type="submit" class="btn primary">Ok</button>
      </div>
    </form>
  </dialog>`,
};

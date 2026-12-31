// Autoguardado con debounce. Nunca corre dos guardados a la vez y nunca olvida
// un cambio: si falla, sigue pendiente hasta que un reintento funcione.
export class Autosave {
  constructor(save, { delay = 400, onState = () => {} } = {}) {
    Object.assign(this, { save, delay, onState, dirty: false, running: null, timer: null });
  }

  markDirty() {
    this.dirty = true;
    this.onState('saving');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delay);
  }

  // Devuelve true cuando todo quedó guardado.
  flush() {
    clearTimeout(this.timer);
    this.running ??= this.#run().finally(() => { this.running = null; });
    return this.running;
  }

  async #run() {
    while (this.dirty) {
      this.dirty = false;
      try {
        await this.save();
      } catch (error) {
        console.error('No se pudo guardar', error?.name);
        this.dirty = true;
        this.onState('error');
        return false;
      }
      if (!this.dirty) this.onState('saved');
    }
    return true;
  }
}

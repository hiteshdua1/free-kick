// Remembers progress and the sound switch on this device. Where storage is blocked it simply forgets.
export const saved = {
  get() {
    try {
      return JSON.parse(localStorage.getItem('free-kick') || '{}');
    } catch {
      return {};
    }
  },
  set(changes) {
    try {
      localStorage.setItem('free-kick', JSON.stringify({ ...saved.get(), ...changes }));
    } catch {}
  },
};

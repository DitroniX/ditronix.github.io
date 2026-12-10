(() => {
  const key = 'ditronix-documentation-theme';
  const modes = ['light', 'dark'];
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  let mode = modes.includes(saved) ? saved : 'dark';

  function applyTheme() {
    document.documentElement.dataset.theme = mode;
    for (const control of document.querySelectorAll('.ditronix-theme-select')) {
      control.value = mode;
    }
  }

  applyTheme();
  addEventListener('storage', (event) => {
    if (event.key !== key) return;
    mode = modes.includes(event.newValue) ? event.newValue : 'dark';
    applyTheme();
  });

  customElements.define('ditronix-theme', class extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return;
      this.innerHTML = `<label>Theme
        <select class="ditronix-theme-select">
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>`;
      const control = this.querySelector('select');
      control.value = mode;
      control.addEventListener('change', () => {
        mode = control.value;
        try { localStorage.setItem(key, mode); } catch {}
        applyTheme();
      });
    }
  });
})();

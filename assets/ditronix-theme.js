(() => {
  const key = 'ditronix-documentation-theme';
  const modes = ['system', 'light', 'dark'];
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  let mode = modes.includes(saved) ? saved : 'system';

  function applyTheme() {
    document.documentElement.dataset.theme =
      mode === 'system' ? (systemTheme.matches ? 'dark' : 'light') : mode;
    for (const control of document.querySelectorAll('.ditronix-theme-select')) {
      control.value = mode;
    }
  }

  applyTheme();
  systemTheme.addEventListener('change', applyTheme);
  addEventListener('storage', (event) => {
    if (event.key !== key) return;
    mode = modes.includes(event.newValue) ? event.newValue : 'system';
    applyTheme();
  });

  customElements.define('ditronix-theme', class extends HTMLElement {
    connectedCallback() {
      if (this.firstElementChild) return;
      this.innerHTML = `<label>Theme
        <select class="ditronix-theme-select">
          <option value="system">System</option>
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

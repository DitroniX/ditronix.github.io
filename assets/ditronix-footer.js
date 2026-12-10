class DitronixFooter extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;

    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { display: block; width: var(--ditronix-footer-width, min(calc(100% - 2rem), var(--ditronix-document-width, 76rem))); margin: .75rem auto; }
        footer {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
          align-items: center;
          gap: .5rem 1rem;
          padding: .75rem clamp(1rem, 4vw, 2.5rem);
          border-radius: .75rem;
          background: var(--ditronix-bar-background, #241841);
          color: #fff;
          font: .9rem/1.5 system-ui, sans-serif;
        }
        a { color: inherit; text-underline-offset: .15em; }
        a:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
        .sitemap { justify-self: end; }
        @media (max-width: 48rem) {
          footer { grid-template-columns: 1fr auto; }
          .copyright { grid-column: 1 / -1; }
        }
        @media print { :host { display: none; } }
      </style>
      <footer>
        <span class="copyright">&copy; 1981 - ${new Date().getFullYear()}
          <a href="https://ditronix.net/" target="_blank" rel="noopener" aria-label="DitroniX shop (opens in a new tab)">DitroniX</a> | Dave Williams | G8PUO
        </span>
        <a href="/">DitroniX Documentation</a>
        <a class="sitemap" href="/sitemap.html">Sitemap</a>
      </footer>
    `;
  }
}

customElements.define('ditronix-footer', DitronixFooter);

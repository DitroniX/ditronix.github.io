const socialLinks = [
  { name: 'Instagram', url: 'https://www.instagram.com/ditronix.iot', icon: 'instagram' },
  { name: 'YouTube', url: 'https://www.youtube.com/@DitroniX', icon: 'youtube' },
  { name: 'X', url: 'https://twitter.com/DitroniX', icon: 'twitter' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/g8puo/', icon: 'linkedin' },
  { name: 'Bluesky', url: 'https://bsky.app/profile/ditronix.bsky.social', icon: 'bluesky' },
  { name: 'Substack', url: 'https://substack.com/@ditronix', icon: 'substack' },
  { name: 'Hackster', url: 'https://www.hackster.io/DitroniX', icon: 'hackster' },
];

class DitronixFooter extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;

    const shadow = this.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { display: block; width: var(--ditronix-footer-width, min(calc(100% - 2rem), var(--ditronix-document-width, 76rem))); margin: .75rem auto; }
        footer {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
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
        nav { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .75rem; }
        .footer-pages { justify-content: flex-end; }
        .social-links { gap: .25rem; }
        .social-links a { display: inline-grid; place-items: center; width: 2rem; height: 2rem; border-radius: .375rem; color: #fff700; }
        .social-links a:hover { background: #ffffff19; }
        .social-links svg { width: 1.2rem; height: 1.2rem; fill: currentColor; }
        .copyright { grid-column: 1 / -1; text-align: center; font-size: .75rem; }
        @media (max-width: 48rem) {
          footer { grid-template-columns: 1fr; }
          .social-links, .footer-pages { justify-content: center; }
        }
        @media print { :host { display: none; } }
      </style>
      <footer>
        <nav class="social-links" aria-label="DitroniX social media">
          ${socialLinks.map(({ name, url, icon }) => `<a href="${url}" target="_blank" rel="noopener" title="${name}" aria-label="${name} (opens in a new tab)"><svg aria-hidden="true" viewBox="0 0 20 20"><use href="/assets/ditronix-social.svg#${icon}"></use></svg></a>`).join('')}
        </nav>
        <nav class="footer-pages" aria-label="Footer navigation">
          <a href="/">DitroniX Documentation</a>
          <a href="https://ditronix.net/pages/contact" target="_blank" rel="noopener" aria-label="Contact (opens in a new tab)">Contact</a>
          <a href="/sitemap.html">Sitemap</a>
        </nav>
        <span class="copyright">&copy; 1981 - ${new Date().getFullYear()}
          <a href="https://ditronix.net/" target="_blank" rel="noopener" aria-label="DitroniX shop (opens in a new tab)">DitroniX</a> | Dave Williams | G8PUO
        </span>
      </footer>
    `;
  }
}

customElements.define('ditronix-footer', DitronixFooter);

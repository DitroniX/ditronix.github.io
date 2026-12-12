const socialLinks = [
  { name: 'Instagram', url: 'https://www.instagram.com/ditronix.iot', icon: 'instagram' },
  { name: 'YouTube', url: 'https://www.youtube.com/@DitroniX', icon: 'youtube' },
  { name: 'X', url: 'https://twitter.com/DitroniX', icon: 'twitter' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/g8puo/', icon: 'linkedin' },
  { name: 'Bluesky', url: 'https://bsky.app/profile/ditronix.bsky.social', icon: 'bluesky' },
  { name: 'Substack', url: 'https://substack.com/@ditronix', icon: 'substack' },
  { name: 'Hackster', url: 'https://www.hackster.io/DitroniX', icon: 'hackster' },
];

const measurementId = 'G-MM2DPLLY5M';
const analyticsPreference = 'ditronix-analytics';
const analyticsDisabled = 'ga-disable-' + measurementId;
let analyticsStarted = false;

function savedAnalyticsChoice() {
  try {
    const choice = localStorage.getItem(analyticsPreference);
    return choice === 'on' || choice === 'off' ? choice : null;
  } catch {
    return null;
  }
}

function startAnalytics() {
  window[analyticsDisabled] = false;
  if (analyticsStarted) return;
  analyticsStarted = true;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('js', new Date());
  gtag('config', measurementId, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: location.origin + location.pathname,
  });
  window.addEventListener('ditronix-search-analytics', ({ detail }) => {
    if (window[analyticsDisabled] || !detail ||
        !['view_search_results', 'search_result_click'].includes(detail.event)) return;
    gtag('event', detail.event, detail.parameters);
  });

  const tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
  document.head.append(tag);
}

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
        a, button { color: inherit; text-underline-offset: .15em; }
        button { border: 0; background: none; padding: 0; font: inherit; text-decoration: underline; cursor: pointer; }
        :is(a, button):focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
        nav { display: flex; flex-wrap: wrap; align-items: center; gap: .25rem .75rem; }
        .footer-pages { justify-content: flex-end; }
        .social-links { gap: .25rem; }
        .social-links a { display: inline-grid; place-items: center; width: 2rem; height: 2rem; border-radius: .375rem; color: #fff700; }
        .social-links a:hover { background: #ffffff19; }
        .social-links svg { width: 1.2rem; height: 1.2rem; fill: currentColor; }
        .copyright { text-align: center; font-size: .75rem; }
        .consent-banner {
          position: fixed; z-index: 20; inset: auto .75rem max(.75rem, env(safe-area-inset-bottom));
          max-width: 42rem; margin-inline: auto; padding: .85rem 1rem;
          border: 1px solid #a58bcc; border-radius: .75rem;
          background: var(--ditronix-bar-background, #241841); color: #fff;
          font: .875rem/1.45 system-ui, sans-serif;
          box-shadow: 0 .5rem 2rem #0006;
        }
        .consent-banner h2 { margin: 0; font: inherit; font-weight: 700; }
        .consent-banner p { margin: .25rem 0 .625rem; }
        .consent-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
        .consent-actions button {
          min-height: 2.75rem; padding: .375rem .65rem;
          border: 1px solid #a58bcc; border-radius: .5rem;
          font-weight: 650; text-decoration: none;
        }
        .consent-actions button:hover { background: #ffffff19; }
        dialog {
          max-width: min(26rem, calc(100% - 2rem));
          border: 1px solid #a58bcc;
          border-radius: .75rem;
          background: var(--ditronix-bar-background, #241841);
          color: #fff;
          font: .9rem/1.5 system-ui, sans-serif;
        }
        dialog::backdrop { background: #0009; }
        dialog h2 { margin-top: 0; }
        dialog .close { margin-inline-start: 1rem; }
        @media (max-width: 56rem) {
          footer { grid-template-columns: 1fr; }
          .social-links, .footer-pages { justify-content: center; }
        }
        @media print { :host { display: none; } }
      </style>
      <footer>
        <nav class="social-links" aria-label="DitroniX social media">
          ${socialLinks.map(({ name, url, icon }) => `<a href="${url}" target="_blank" rel="noopener" title="${name}" aria-label="${name} (opens in a new tab)"><svg aria-hidden="true" viewBox="0 0 20 20"><use href="/assets/ditronix-social.svg#${icon}"></use></svg></a>`).join('')}
        </nav>
        <span class="copyright">&copy; 1981 - ${new Date().getFullYear()}
          <a href="https://ditronix.net/" target="_blank" rel="noopener" aria-label="DitroniX shop (opens in a new tab)">DitroniX</a> | Dave Williams | G8PUO
        </span>
        <nav class="footer-pages" aria-label="Footer navigation">
          <a href="/" aria-label="DitroniX Documentation">Documentation</a>
          <a href="/repositories" aria-label="Files and Code Folders">Files &amp; Code</a>
          <a href="https://ditronix.net/pages/contact" target="_blank" rel="noopener" aria-label="Contact (opens in a new tab)">Contact</a>
          <a href="/sitemap">Sitemap</a>
          <button type="button" class="privacy" aria-haspopup="dialog">Privacy</button>
          <a href="https://ditronix.net/">Shop</a>
        </nav>
      </footer>
      <section class="consent-banner" aria-labelledby="consent-title" hidden>
        <h2 id="consent-title">Analytics preferences</h2>
        <p>Help us improve DitroniX Documentation by allowing Google Analytics to measure visits and search activity. You can change your choice under Privacy.</p>
        <div class="consent-actions">
          <button type="button" class="consent-accept">Accept analytics</button>
          <button type="button" class="consent-decline">Continue without analytics</button>
        </div>
      </section>
      <dialog aria-labelledby="privacy-title">
        <h2 id="privacy-title">Privacy preferences</h2>
        <p>Allow Google Analytics to measure visits, downloads, outbound links, recognised search topics and search result clicks. You can change this preference at any time.</p>
        <button type="button" class="analytics" aria-pressed="false">Allow analytics</button>
        <button type="button" class="close">Close</button>
      </dialog>
    `;
    const privacyDialog = shadow.querySelector('dialog');
    shadow.querySelector('.privacy').addEventListener('click', () => privacyDialog.showModal());
    shadow.querySelector('.close').addEventListener('click', () => privacyDialog.close());
    const analyticsButton = shadow.querySelector('.analytics');
    const updateAnalytics = (enabled) => {
      analyticsButton.setAttribute('aria-pressed', String(enabled));
      if (enabled) startAnalytics();
      else window[analyticsDisabled] = true;
    };
    const banner = shadow.querySelector('.consent-banner');
    const choice = savedAnalyticsChoice();
    updateAnalytics(choice === 'on');
    banner.hidden = choice !== null;

    const saveChoice = (enabled) => {
      try { localStorage.setItem(analyticsPreference, enabled ? 'on' : 'off'); } catch { /* Apply for this page only. */ }
      updateAnalytics(enabled);
      banner.hidden = true;
    };
    shadow.querySelector('.consent-accept').addEventListener('click', () => saveChoice(true));
    shadow.querySelector('.consent-decline').addEventListener('click', () => saveChoice(false));
    analyticsButton.addEventListener('click', () => {
      saveChoice(analyticsButton.getAttribute('aria-pressed') !== 'true');
    });
  }
}

customElements.define('ditronix-footer', DitronixFooter);

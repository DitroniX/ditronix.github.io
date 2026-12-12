const button = document.querySelector('[data-document-share]');
const feedback = document.querySelector('[data-document-share-status]');

button?.addEventListener('click', async () => {
  const canonical = document.querySelector('link[rel="canonical"]')?.href;
  const url = new URL(canonical || location.pathname, location.href);
  url.hash = location.hash;
  const title = document.title;
  feedback.textContent = '';

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url: url.href });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }

  try {
    await navigator.clipboard.writeText(url.href);
    feedback.textContent = 'Link copied';
  } catch {
    window.prompt('Copy this link to share the page', url.href);
  }
});

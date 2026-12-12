const form = document.querySelector('.documentation-search form');
const input = form.querySelector('input');
const clear = form.querySelector('button');
const status = form.querySelector('[data-search-status]');
const results = form.querySelector('ul');
const endpoints = [...document.querySelectorAll('[data-search-index]')].map((card) => card.dataset.searchIndex);
const libraryCounts = form.querySelector('[data-library-counts]');
const resultLimit = 8;
let catalogRequest;
let revision = 0;

async function showLibraryCounts() {
  const projectSitemaps = new Set(['/sitemap.xml']);
  for (const endpoint of endpoints) {
    const index = new URL(endpoint, location.href);
    if (!index.pathname.startsWith('/projects/')) projectSitemaps.add(new URL('sitemap.xml', index).pathname);
  }
  const lists = await Promise.all([...projectSitemaps].map(async (path) => {
    const response = await fetch(path, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Documentation sitemap unavailable');
    const sitemap = new DOMParser().parseFromString(await response.text(), 'text/xml');
    return [...sitemap.querySelectorAll('loc')].map((entry) => new URL(entry.textContent.trim()).pathname);
  }));
  const paths = [...new Set(lists.flat())].filter((path) =>
    path !== '/' && path !== '/repositories.html' && !path.endsWith('/sitemap.html'));
  const brochures = paths.filter((path) => /\.pdf$/i.test(path)).length;
  const { wikiPages, codeFolders, codeExamples, repositoryPdfs } = libraryCounts.dataset;
  const totals = [
    [endpoints.length, 'project', 'projects'],
    [paths.length - brochures, 'documentation page', 'documentation pages'],
    [brochures, 'brochure', 'brochures'],
    ...(repositoryPdfs === undefined ? [] : [[Number(repositoryPdfs), 'repository PDF', 'repository PDFs']]),
    ...(wikiPages === undefined ? [] : [[Number(wikiPages), 'wiki page', 'wiki pages']]),
    ...(codeFolders === undefined ? [] : [[Number(codeFolders), 'code folder', 'code folders']]),
    ...(codeExamples === undefined ? [] : [[Number(codeExamples), 'code example', 'code examples']]),
  ];
  libraryCounts.replaceChildren(...totals.flatMap(([count, singular, plural], index) => {
    const number = document.createElement('strong');
    number.textContent = new Intl.NumberFormat('en-GB').format(count);
    return [index ? ' · ' : '', number, ' ' + (count === 1 ? singular : plural)];
  }));
}

function normalize(value) {
  return value.normalize('NFKD').toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/([a-z])[-\u2010-\u2015](?=\d)/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function loadCatalog() {
  if (!catalogRequest) {
    catalogRequest = Promise.allSettled(endpoints.map(async (endpoint) => {
      const response = await fetch(endpoint, { cache: 'no-cache' });
      if (!response.ok) throw new Error('Documentation index unavailable');
      const { project, pages } = await response.json();
      return pages.map((page) => ({
        ...page,
        project,
        titleKey: normalize(page.title),
        contentKey: normalize(`${project} ${page.title} ${page.text}`),
      }));
    })).then((indexes) => {
      const available = indexes.filter((index) => index.status === 'fulfilled');
      const incomplete = available.length !== endpoints.length;
      if (incomplete) catalogRequest = undefined;
      return { pages: available.flatMap((index) => index.value), incomplete };
    });
  }
  return catalogRequest;
}

function makeResult({ title, url, text, project }, words) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  const heading = document.createElement('strong');
  const board = document.createElement('small');
  const excerpt = document.createElement('span');
  const paragraphs = text.match(/[^.!?]+[.!?]?/g) ?? [];
  const match = paragraphs.find((paragraph) => words.some((word) => normalize(paragraph).includes(word)));
  const snippet = (match ?? text).trim();
  link.href = url;
  heading.textContent = title;
  board.textContent = project;
  excerpt.textContent = snippet.length > 175 ? `${snippet.slice(0, 172).trimEnd()}…` : snippet;
  link.append(heading, board, excerpt);
  item.append(link);
  return item;
}

async function updateSearch() {
  const request = ++revision;
  const phrase = normalize(input.value);
  const words = phrase.split(' ').filter(Boolean);
  clear.disabled = !input.value;
  results.replaceChildren();
  results.hidden = true;
  status.textContent = words.length ? 'Searching documentation…' : '';
  if (!words.length) return;

  const { pages, incomplete } = await loadCatalog();
  if (request !== revision) return;
  const rank = ({ titleKey, contentKey }) =>
    (titleKey === phrase ? 12 : titleKey.includes(phrase) ? 8 : 0)
    + words.filter((word) => titleKey.includes(word)).length * 2
    + Number(contentKey.includes(phrase));
  const matches = pages.filter((page) => words.every((word) => page.contentKey.includes(word)))
    .sort((a, b) => rank(b) - rank(a) || a.title.localeCompare(b.title));
  const shown = matches.slice(0, resultLimit);
  results.replaceChildren(...shown.map((page) => makeResult(page, words)));
  results.hidden = !shown.length;
  if (incomplete && !pages.length) {
    status.textContent = 'Search is temporarily unavailable. You can still browse the projects below.';
    return;
  }
  const count = matches.length;
  const message = count > resultLimit ? `Showing ${shown.length} of ${count} matching pages.`
    : count === 1 ? '1 matching page.' : count ? `${count} matching pages.` : 'No pages match. Try another term.';
  status.textContent = incomplete ? `${message} Some project indexes are temporarily unavailable.` : message;
}

function clearSearch() {
  input.value = '';
  input.focus();
  updateSearch();
}

input.addEventListener('input', updateSearch);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && input.value) {
    event.preventDefault();
    clearSearch();
  }
});
clear.addEventListener('click', clearSearch);
form.addEventListener('submit', (event) => {
  event.preventDefault();
  results.querySelector('a')?.focus();
});
addEventListener('pageshow', updateSearch);
showLibraryCounts().catch(() => { /* Keep the descriptive summary if a sitemap is unavailable. */ });

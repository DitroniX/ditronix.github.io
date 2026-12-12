import { countPublishedDocumentation } from './documentation-totals.js';

const root = document.querySelector('#repository-directory');

function initialize() {
  const filter = root.querySelector('.ditronix-doc-filter');
  const search = filter?.querySelector('.ditronix-doc-filter__search');
  const projects = [...root.querySelectorAll('.ditronix-doc-project')];
  if (!search || !projects.length || !search.hidden) return;
  const repositoryActions = projects.flatMap((project) => {
    const repository = project.querySelector('[data-github-repository]') ??
      [...project.querySelectorAll('a.ditronix-support-contact')].find((anchor) => anchor.textContent.trim() === 'Repository');
    if (!repository) return [];
    const row = repository.parentElement;
    row.style.gap = 'var(--repository-action-gap, .4em .6em)';
    row.parentElement.style.paddingInlineStart = 'var(--repository-action-indent, 1em)';
    row.append(repository);
    return [{ row, repository }];
  });

  const input = filter.querySelector('input');
  const clear = filter.querySelector('button');
  const status = filter.querySelector('[role="status"]');
  const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const results = root.querySelector('[aria-label="PDF search results"]');
  const resultsList = results.querySelector('ul');
  const textResults = root.querySelector('.ditronix-text-results');
  const textList = textResults.querySelector('ul');
  const entries = projects.map((project) => {
    const name = project.querySelector('h5')?.textContent || '';
    return { project, name, title: normalize(name) };
  });
  const codeResults = root.querySelector('.ditronix-code-results');
  const layout = document.createElement('div');
  layout.className = 'ditronix-doc-results';
  const columns = document.createElement('div');
  columns.className = 'ditronix-doc-results__columns';
  const repositories = document.createElement('div');
  repositories.className = 'ditronix-doc-results__repositories';
  const repositoryHeading = document.createElement('h2');
  repositoryHeading.className = 'ditronix-doc-results__heading';
  repositoryHeading.textContent = 'Matching repositories';
  repositoryHeading.hidden = true;
  const resources = document.createElement('div');
  resources.className = 'ditronix-doc-results__resources';
  const resourceHeading = document.createElement('h2');
  resourceHeading.className = 'ditronix-doc-results__heading';
  resourceHeading.textContent = 'Search results';
  projects[0].before(layout);
  layout.append(columns);
  columns.append(repositories, resources);
  repositories.append(repositoryHeading, ...projects);
  resources.append(resourceHeading, codeResults, textResults, results);
  const codeList = codeResults.querySelector('ul');
  const codeLimit = codeResults.querySelector('p');
  const setResultCount = (group, count) => {
    group.hidden = count === 0;
    group.querySelector('.ditronix-doc-result-count').textContent = `(${count})`;
    if (!count) group.open = false;
  };
  const codeData = root.querySelector('.ditronix-doc-code-index').textContent;
  const webCodeLinks = new Map();
  for (const { repo, branch, paths } of JSON.parse(codeData)) {
    for (const path of paths) {
      const folder = path.split('/').map(encodeURIComponent).join('/');
      webCodeLinks.set('/DitroniX/' + repo + '/blob/' + branch + '/' + path,
        '/code/' + encodeURIComponent(repo) + '/' + folder + '/');
    }
  }
  const codeIndex = new Map(JSON.parse(codeData).map((group) => [group.repo, group]));
  const codeFolders = entries.flatMap(({ project, name }) => {
    const repository = project.querySelector('[data-github-repository]');
    const repo = repository ? new URL(repository.href).pathname.split('/')[2] : name.trim();
    const group = codeIndex.get(repo);
    if (!group) return [];
    return group.paths.map((path) => ({
      name,
      project,
      path,
      leaf: normalize(path.split('/').at(-1)),
      text: normalize(name + ' ' + path + ' code folder'),
      href: 'https://github.com/DitroniX/' + encodeURIComponent(group.repo)
        + '/tree/' + encodeURIComponent(group.branch) + '/' + path.split('/').map(encodeURIComponent).join('/'),
    }));
  });
  const pdfs = new Map();
  const documents = [];

  for (const { project, name } of entries) {
    for (const link of project.querySelectorAll('a[data-pdf]')) {
      const key = link.dataset.pdf;
      if (!pdfs.has(key)) pdfs.set(key, []);
      pdfs.get(key).push({ link, name, project, text: normalize(link.textContent + ' ' + name) });
    }
    for (const link of project.querySelectorAll('li > a:not([data-pdf])')) {
      const url = new URL(link.dataset.exampleSource || link.dataset.readmeSource || link.href);
      const type = link.hasAttribute('data-code-example') ? 'Code example'
        : link.closest('.ditronix-doc-wiki-links') ? 'Wiki page' : 'Repository document';
      const path = decodeURIComponent(url.pathname).split('/').slice(3).join(' ');
      const codeDocs = type === 'Code example'
        ? webCodeLinks.get(decodeURIComponent(url.pathname.slice(0, url.pathname.lastIndexOf('/')))) : undefined;
      const readme = link.dataset.readmeText ? decodeURIComponent(link.dataset.readmeText) : '';
      const text = normalize([link.textContent, name, path, readme].join(' '));
      documents.push({ link, name, project, type, codeDocs, text });
    }
  }

  const wikiTotal = documents.filter((item) => item.type === 'Wiki page').length;
  const exampleTotal = documents.filter((item) => item.type === 'Code example').length;
  let publishedCounts;
  const librarySummary = () => [
    entries.length + (entries.length === 1 ? ' project' : ' projects'),
    ...(publishedCounts ? [
      publishedCounts.documentationPages + (publishedCounts.documentationPages === 1 ? ' documentation page' : ' documentation pages'),
      publishedCounts.brochures + (publishedCounts.brochures === 1 ? ' brochure' : ' brochures'),
    ] : []),
    pdfs.size + (pdfs.size === 1 ? ' repository PDF' : ' repository PDFs'),
    wikiTotal + ' wiki pages',
    codeFolders.length + ' code folders',
    exampleTotal + ' code examples',
  ].join(' · ');
  function update() {
    const terms = normalize(input.value).split(' ').filter((term) => term && term !== 'and' && term !== 'or');
    const projectNames = new Set(entries.map(({ title }) => title.split(' ')[0]));
    const selectedProjects = [...new Set(terms.filter((term) => projectNames.has(term)))];
    const filters = selectedProjects.length > 1
      ? terms.filter((term) => !selectedProjects.includes(term))
      : terms;
    const matchesTerms = (text) => filters.every((term) => text.includes(term))
      && (selectedProjects.length < 2 || selectedProjects.some((name) => text.split(' ').includes(name)));
    const matches = [];
    const namedProjects = new Set();
    if (terms.length) {
      for (const copies of pdfs.values()) {
        const matchingCopies = copies.filter((copy) => matchesTerms(copy.text));
        if (matchingCopies.length) {
          matches.push({ link: matchingCopies[0].link, names: [...new Set(copies.map((c) => c.name))] });
          for (const { name, project } of matchingCopies) {
            if (terms.includes(normalize(name).split(' ')[0])) namedProjects.add(project);
          }
        }
      }
    }

    const matchingDocuments = terms.length
      ? documents.filter((item) => matchesTerms(item.text))
      : [];
    if (selectedProjects.length === 0 && filters.length > 1) {
      const exactTypes = new Set(matchingDocuments.map((item) => item.type));
      const exactDocuments = new Set(matchingDocuments);
      for (const item of documents) {
        const canMatchPartially = item.type === 'Wiki page' || !exactTypes.has(item.type);
        if (canMatchPartially && !exactDocuments.has(item) && filters.some((term) => item.text.includes(term))) {
          matchingDocuments.push({ ...item, related: true });
        }
      }
    }
    for (const { name, project } of matchingDocuments) {
      if (terms.includes(normalize(name).split(' ')[0])) namedProjects.add(project);
    }
    matchingDocuments.sort((a, b) => Number(Boolean(a.related)) - Number(Boolean(b.related))
      || a.link.textContent.localeCompare(b.link.textContent));

    const folderQuery = filters.join(' ');
    const matchingFolders = terms.length ? codeFolders.filter((item) => matchesTerms(item.text)) : [];
    const folderRank = (item) =>
      Number(item.leaf !== folderQuery) + Number(!folderQuery || !item.leaf.includes(folderQuery));
    matchingFolders.sort((a, b) => folderRank(a) - folderRank(b)
      || a.path.localeCompare(b.path) || a.name.localeCompare(b.name));

    const folderProjects = new Set(matchingFolders.map(({ project }) => project));
    codeList.replaceChildren(...matchingFolders.slice(0, 50).map(({ href, name, path }) => {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = path;
      const context = document.createElement('small');
      context.textContent = name;
      row.append(link, context);
      return row;
    }));
    setResultCount(codeResults, matchingFolders.length);
    codeLimit.hidden = matchingFolders.length <= 50;
    codeLimit.textContent = codeLimit.hidden ? '' : 'Showing 50 of ' + matchingFolders.length + ' code folders. Narrow your search to see more.';

    let visible = 0;
    for (const { project, title } of entries) {
      const match = matchesTerms(title) || namedProjects.has(project) || folderProjects.has(project);
      project.hidden = !match;
      if (match) visible++;
    }

    matches.sort((a, b) => a.link.textContent.localeCompare(b.link.textContent));
    const rows = matches.map(({ link, names }) => {
      const row = document.createElement('li');
      const shown = document.createElement('a');
      shown.href = link.href;
      if (new URL(shown.href).origin !== location.origin) {
        shown.target = '_blank';
        shown.rel = 'noopener noreferrer';
      }
      shown.textContent = link.textContent;
      const projects = document.createElement('small');
      projects.textContent = names.join(' · ');
      row.append(shown, projects);
      return row;
    });
    resultsList.replaceChildren(...rows);
    setResultCount(results, matches.length);
    textList.replaceChildren(...matchingDocuments.map(({ link, name, type, related, codeDocs }) => {
      const row = document.createElement('li');
      const shown = document.createElement('a');
      shown.href = link.href;
      if (new URL(shown.href).origin !== location.origin) {
        shown.target = '_blank';
        shown.rel = 'noopener noreferrer';
      }
      shown.textContent = link.textContent;
      const context = document.createElement('small');
      context.textContent = (related ? 'Related ' + type.toLowerCase() : type) + ' · ' + name;
      row.append(shown, context);
      if (codeDocs) {
        const readme = document.createElement('a');
        readme.href = codeDocs;
        readme.textContent = link.hasAttribute('data-example-source') ? 'Example folder' : 'Read on DitroniX';
        row.append(readme);
      }
      return row;
    }));
    setResultCount(textResults, matchingDocuments.length);
    layout.classList.toggle('ditronix-doc-results--searching', Boolean(terms.length));
    repositoryHeading.hidden = !terms.length;
    repositories.hidden = !visible;
    resources.hidden = codeResults.hidden && textResults.hidden && results.hidden;

    clear.disabled = !input.value;
    const summary = [visible + (visible === 1 ? ' repository' : ' repositories')];
    const pdfCount = terms.length ? matches.length : pdfs.size; summary.push(pdfCount + (pdfCount === 1 ? ' PDF' : ' PDFs'));
    if (matchingDocuments.length) {
      const wikiCount = matchingDocuments.filter((item) => item.type === 'Wiki page').length;
      const exampleCount = matchingDocuments.filter((item) => item.type === 'Code example').length;
      const textCount = matchingDocuments.length - wikiCount - exampleCount;
      if (textCount) summary.push(textCount + (textCount === 1 ? ' document' : ' documents'));
      if (wikiCount) summary.push(wikiCount + (wikiCount === 1 ? ' wiki page' : ' wiki pages'));
      if (exampleCount) summary.push(exampleCount + (exampleCount === 1 ? ' code example' : ' code examples'));
    }
    const folderCount = matchingFolders.length;
    if (folderCount) summary.push(folderCount + (folderCount === 1 ? ' code folder' : ' code folders'));
    const message = !terms.length
      ? librarySummary()
      : visible || matches.length || matchingDocuments.length || folderCount
        ? summary.join(' · ')
        : 'No matching repositories, documents or code folders.';
    const parts = message.split(/(\d+)/).filter(Boolean);
    status.replaceChildren(...parts.map((part) => {
      if (!/^\d+$/.test(part)) return document.createTextNode(part);
      const number = document.createElement('strong');
      number.textContent = new Intl.NumberFormat('en-GB').format(Number(part));
      return number;
    }));
  }

  async function usePublishedGuides() {
    const site = location.origin;
    async function loadPage(path, type) {
      const response = await fetch(new URL(path, site), { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Documentation directory unavailable');
      return new DOMParser().parseFromString(await response.text(), type);
    }
    const wren = '/WREN-Recliner-Linear-Motor-Controller-IoT-Home-Automation/';
    const [directory, ...sitemaps] = await Promise.allSettled([
      loadPage('/', 'text/html'),
      loadPage('/sitemap.xml', 'text/xml'),
      loadPage(wren + 'sitemap.xml', 'text/xml'),
    ]);
    if (sitemaps.every(({ status }) => status === 'fulfilled')) {
      publishedCounts = countPublishedDocumentation(sitemaps.map(({ value }) => value));
      if (!input.value.trim()) update();
    }
    if (directory.status !== 'fulfilled') return;

    const repositories = new Map();
    const brochures = new Map();
    for (const card of directory.value.querySelectorAll('.project-card')) {
      const repository = [...card.querySelectorAll('nav a[href^="https://github.com/DitroniX/"]')].find((anchor) =>
        /^\/DitroniX\/[^/]+\/?$/i.test(new URL(anchor.getAttribute('href')).pathname));
      if (!repository) continue;
      const docs = card.querySelector('[data-public-wiki]') ??
        [...card.querySelectorAll('nav a')].find((anchor) => anchor.textContent.trim() === 'Docs');
      const repo = new URL(repository.getAttribute('href')).pathname.split('/')[2].toLowerCase();
      if (docs) {
        const home = new URL(docs.getAttribute('href'), site);
        if (home.origin === site) repositories.set(repo, home);
      }
      const brochure = [...card.querySelectorAll('nav a[href]')].find((anchor) => anchor.textContent.trim() === 'Brochure');
      if (brochure) {
        const url = new URL(brochure.getAttribute('href'), site);
        if (url.origin === site) brochures.set(repo, url.href);
      }
    }

    for (const { row, repository } of repositoryActions) {
      const repo = new URL(repository.href).pathname.split('/')[2].toLowerCase();
      const url = brochures.get(repo);
      if (!url) continue;
      const link = document.createElement('a');
      link.className = repository.className;
      link.href = url;
      link.textContent = 'Brochure';
      row.prepend(link);
    }

    const wikiFolders = new Set([...repositories.values()].map((home) => new URL('.', home).pathname));
    const pagesByFolder = new Map();
    const key = (name) => decodeURIComponent(name).replaceAll(' ', '-').toLowerCase();
    for (const sitemap of sitemaps) {
      if (sitemap.status !== 'fulfilled') continue;
      for (const entry of sitemap.value.querySelectorAll('loc')) {
        const url = new URL(entry.textContent.trim());
        if (url.origin !== site) continue;
        const folder = new URL('.', url).pathname;
        const name = url.pathname.split('/').at(-1);
        if (!wikiFolders.has(folder)) continue;
        if (!pagesByFolder.has(folder)) pagesByFolder.set(folder, new Map());
        const pages = pagesByFolder.get(folder);
        const slug = key(name.replace(/\.html$/, ''));
        // Keep ambiguous matches on GitHub.
        pages.set(slug, pages.has(slug) ? null : url.href);
      }
    }

    let changed = false;
    for (const link of root.querySelectorAll('.ditronix-doc-wiki-links a[href]')) {
      const source = new URL(link.href);
      const [, owner, repo, area, page = 'Home'] = source.pathname.split('/');
      if (source.origin !== 'https://github.com' || owner?.toLowerCase() !== 'ditronix' || area !== 'wiki') continue;
      const home = repositories.get(repo.toLowerCase());
      if (!home) continue;
      const slug = key(page);
      const pages = pagesByFolder.get(new URL('.', home).pathname);
      const target = pages?.get(slug === 'home' ? key(home.pathname.split('/').at(-1).replace(/\.html$/, '')) : slug);
      if (!target) continue;
      const destination = new URL(target);
      destination.hash = source.hash;
      link.href = destination.href;
      link.removeAttribute('target');
      changed = true;
    }
    if (changed && input.value.trim()) update();
  }

  usePublishedGuides().catch(() => { /* Original Wiki URLs remain available. */ });
  input.addEventListener('input', update);
  function clearSearch() {
    input.value = '';
    update();
    input.focus();
  }
  clear.addEventListener('click', clearSearch);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && input.value) {
      event.preventDefault();
      clearSearch();
    }
  });
  update();
  search.hidden = false;
}

initialize();

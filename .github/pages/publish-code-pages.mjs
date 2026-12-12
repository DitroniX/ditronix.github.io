import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Marked } from 'marked';

const github = 'https://github.com/DitroniX/';
const raw = 'https://raw.githubusercontent.com/DitroniX/';
const readmeName = /^readme(?:\.(?:md|markdown|txt))?$/i;
const encodePath = (value) => value.split('/').map(encodeURIComponent).join('/');
const decodePath = (value) => {
  try { return decodeURIComponent(value); } catch { return value; }
};
const escape = (value) => value.replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const pageLink = (url, text) => '<a href="' + escape(url) + '">' + escape(text) + '</a>';
const list = (items) => '<ul>' + items.map((item) => '<li>' + item + '</li>').join('') + '</ul>';
const folderRoute = (repo, folder = '') => '/code/' + encodeURIComponent(repo) + '/' + (folder ? encodePath(folder) + '/' : '');
const validFolder = (folder) => folder.split('/').every((part) => part && part !== '.' && part !== '..' && !part.includes('\\'));
const stemArtwork = raw + 'DitroniX/main/Files/';
const stemFooter = '<p align="center"><a href="https://www.stem.org.uk/"><img src="' + stemArtwork +
  'STEM%20Learning.png" alt="DitroniX supporting STEM Learning" width="49%"></a> <img src="' + stemArtwork +
  'STEM%20Ambassadors%20Volunteer.png" alt="STEM Ambassadors Volunteer" width="49%"></p>';

async function loadReadme(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return (await response.text()).replace(/^\uFEFF/, '');
    } catch (error) {
      if (attempt === 3) throw new Error('Could not read ' + url + ': ' + error.message, { cause: error });
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

function renderReadme(markdown, branchRoot, sourcePath, folders, repo) {
  const base = new URL(encodePath(sourcePath), branchRoot);
  const parser = new Marked({
    renderer: {
      html({ text }) {
        if (text.trim() === stemFooter) return stemFooter;
        return escape(text.replace(/<!--[\s\S]*?-->/g, '')
          .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
          .replace(/<[^>]*>/g, ' '));
      },
      heading({ tokens, depth }) {
        const title = this.parser.parseInline(tokens);
        const id = title.replace(/<[^>]*>/g, '').toLowerCase().replace(/[^a-z0-9 _-]/g, '').replace(/\s+/g, '-');
        const level = Math.max(2, depth);
        return '<h' + level + ' id="' + escape(id) + '">' + title + '</h' + level + '>';
      },
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens);
        if (href.startsWith('#')) return '<a href="' + escape(href) + '">' + text + '</a>';
        const resolved = URL.parse(href, base);
        if (!resolved || !['https:', 'http:', 'mailto:'].includes(resolved.protocol)) return text;
        let destination = resolved.href;
        if (destination.startsWith(branchRoot)) {
          const relative = decodePath(resolved.pathname.slice(new URL(branchRoot).pathname.length)).replace(/\/$/, '');
          const folder = readmeName.test(path.posix.basename(relative)) ? path.posix.dirname(relative) : relative;
          if (folders.has(folder)) {
            destination = folderRoute(repo, folder) + resolved.hash;
          } else {
            const branch = branchRoot.slice((raw + repo + '/').length, -1);
            destination = github + repo + '/blob/' + branch + '/' + encodePath(relative) + resolved.hash;
          }
        }
        return '<a href="' + escape(destination) + '">' + text + '</a>';
      },
      image({ href, text }) {
        const url = URL.parse(href, base);
        if (!url || !['https:', 'http:'].includes(url.protocol)) return escape(text);
        const githubImage = url.hostname === 'github.com'
          ? url.pathname.match(/^\/DitroniX\/([\w.-]+)\/blob\/(.+)$/i)
          : null;
        let source = githubImage ? raw + githubImage.slice(1).join('/') : url.href;
        // The original screenshot survives in the project artwork archive.
        if (url.href === 'https://ditronix.net/wp-content/uploads/2023/04/LMIC-Tasmota-Integration-WebUI-Main.png') {
          source = '/assets/lmic-tasmota-webui.png';
        }
        return '<img src="' + escape(source) + '" alt="' + escape(text) + '" loading="lazy">';
      },
    },
  });
  // The standard repository footer ends with the shared STEM artwork.
  const trimmed = markdown.trimEnd();
  const heading = trimmed.lastIndexOf('\n## Further information');
  if (heading !== -1 && trimmed.endsWith(stemFooter)) {
    const intro = trimmed.slice(0, heading).trimEnd();
    const project = intro.match(/(?:^|\n)\[Project README\]\([^\n]+\)$/);
    const start = project?.index ?? heading;
    return parser.parse(markdown.slice(0, start)) + '<footer class="document-source-footer">' +
      parser.parse(markdown.slice(start)) + '</footer>';
  }
  return parser.parse(markdown);
}

export async function publishCodePages({ site, groups, directory, render, live, projectRoutes }) {
  const routes = ['/code/'];
  const catalogue = [];
  const publishedReadmes = new Map();
  const readmes = new Map();
  const examples = new Map();
  for (const [, href, attributes] of directory.matchAll(/<a href="(https:\/\/github\.com\/DitroniX\/[\w.-]+\/blob\/[^"<>\s]+)"([^>]*)>/g)) {
    const file = new URL(href);
    const segments = file.pathname.split('/');
    const name = decodePath(segments.at(-1));
    const key = decodePath(file.pathname.slice(0, file.pathname.lastIndexOf('/')));
    if (readmeName.test(name) && (!readmes.has(key) || /\.md$/i.test(name))) readmes.set(key, segments.at(-1));
    if (attributes.includes(' data-code-example=""')) {
      if (!examples.has(key)) examples.set(key, []);
      examples.get(key).push(pageLink(href, name));
    }
  }

  const jobs = [];
  const renderPublishedReadme = async (repo, branch, folders, file, route) => {
    if (!live || !file) return '';
    const branchRoot = raw + repo + '/' + encodePath(branch) + '/';
    const source = new URL(github + repo + '/blob/' + encodePath(branch) + '/' + encodePath(file));
    const url = new URL(encodePath(file), branchRoot);
    let markdown;
    try {
      markdown = await loadReadme(url);
    } catch (error) {
      console.warn(error.message + '; retaining the GitHub link.');
      return '';
    }
    const body = renderReadme(markdown, branchRoot, file, folders, repo);
    if (body.trim()) {
      const text = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16000);
      publishedReadmes.set(decodePath(source.pathname), { route, text });
    }
    return body;
  };
  const writePage = async (route, title, body, sidebar) => {
    const destination = path.join(site, decodeURIComponent(route), 'index.html');
    await mkdir(path.dirname(destination), { recursive: true });
    const navigation = '<aside aria-label="Code navigation">' +
      (sidebar ? sidebar + '<hr>' : '') + list([pageLink('/code/', 'Code documentation'), pageLink('/repositories.html', 'Files and Code Folders'),
        pageLink('/sitemap.html', 'Documentation sitemap')]) + '</aside>';
    await writeFile(destination, render(title, route, 'Code documentation', '/repositories.html', [], navigation, '<h1>' + escape(title) + '</h1>' + body)
      .replace('>GitHub Wiki</a>', '>Files and Code Folders</a>'));
  };

  for (const { repo, branch, paths } of groups) {
    const docs = projectRoutes.get(repo);
    const aqil = docs === '/projects/aqil/';
    const folders = new Set(paths.filter(validFolder));
    if (aqil) {
      folders.add('Certification');
      folders.add('Datasheets and Information');
    }
    if (!folders.size) continue;
    const repoRoute = folderRoute(repo);
    const repoTitle = aqil ? 'AQIL code index' : repo + ' code examples';
    const children = new Map();
    for (const folder of folders) {
      const parent = path.posix.dirname(folder);
      const container = folders.has(parent) ? parent : '';
      if (!children.has(container)) children.set(container, []);
      children.get(container).push(folder);
    }
    const folderLinks = (parent) => list((children.get(parent) ?? []).map((folder) =>
      pageLink(folderRoute(repo, folder), parent ? path.posix.basename(folder) : folder)));
    const codeSidebar = (current = '') => {
      const folderLink = (folder, label) => '<a href="' + escape(folderRoute(repo, folder)) + '"' +
        (folder === current ? ' aria-current="page"' : '') + '>' + escape(label) + '</a>';
      const tree = (parent) => '<ul>' + (children.get(parent) ?? []).map((folder) => {
        const link = folderLink(folder, path.posix.basename(folder));
        if (!children.has(folder)) return '<li>' + link + '</li>';
        const open = !parent || current === folder || current.startsWith(folder + '/');
        return '<li><details' + (open ? ' open' : '') + '><summary>' + link + '</summary>' + tree(folder) + '</details></li>';
      }).join('') + '</ul>';
      return '<nav aria-label="AQIL code folders"><p><strong>' + folderLink('', 'AQIL code index') +
        '</strong></p>' + tree('') + '</nav>';
    };
    routes.push(repoRoute);
    catalogue.push(pageLink(repoRoute, repo));
    jobs.push(() => writePage(repoRoute, repoTitle,
      '<p>' + pageLink(github + repo, 'GitHub repository') + (docs ? ' · ' + pageLink(docs, 'Project documentation') : '') + '</p>' +
      folderLinks(''), aqil ? codeSidebar() : undefined));
    if (aqil) {
      const rootReadme = readmes.get('/DitroniX/' + repo + '/blob/' + branch);
      if (rootReadme) jobs.push(async () => {
        const file = decodePath(rootReadme);
        const route = '/projects/aqil/repository-readme/';
        const body = await renderPublishedReadme(repo, branch, folders, file, route);
        if (!body.trim()) return;
        routes.push(route);
        const source = github + repo + '/blob/' + encodePath(branch) + '/' + encodePath(file);
        await writePage(route, 'AQIL repository README',
          '<p>' + pageLink(source, 'View README on GitHub') +
          (docs ? ' · ' + pageLink(docs, 'AQIL documentation') : '') + '</p>' + body, codeSidebar());
      });
    }
    for (const folder of folders) {
      const route = folderRoute(repo, folder);
      const encoded = encodePath(folder);
      const source = github + repo + '/tree/' + encodePath(branch) + '/' + encoded;
      const key = '/DitroniX/' + repo + '/blob/' + branch + '/' + folder;
      const readme = readmes.get(key);
      const parent = path.posix.dirname(folder);
      const up = folders.has(parent) ? folderRoute(repo, parent) : repoRoute;
      routes.push(route);
      jobs.push(async () => {
        const file = readme && folder + '/' + decodeURIComponent(readme);
        const introductory = '<p>' + (aqil ? '' : pageLink(up, 'Parent code index') + ' · ') + pageLink(source, 'Browse source on GitHub')
          + (file ? ' · ' + pageLink(github + repo + '/blob/' + encodePath(branch) + '/' + encodePath(file), 'README on GitHub') : '') + '</p>';
        const body = await renderPublishedReadme(repo, branch, folders, file, route);
        const links = children.has(folder) ? '<h2>Code folders</h2>' + folderLinks(folder) : '';
        const files = examples.has(key) ? '<h2>Example files</h2>' + list(examples.get(key)) : '';
        const title = (aqil ? 'AQIL' : repo) + ' · ' + folder;
        await writePage(route, title, introductory + body + links + files, aqil ? codeSidebar(folder) : undefined);
      });
    }
  }

  for (let start = 0; start < jobs.length; start += 12) {
    await Promise.all(jobs.slice(start, start + 12).map((job) => job()));
  }
  await writePage('/code/', 'Code documentation', list(catalogue));
  console.log('Published ' + routes.length + ' code documentation and folder pages.');
  return { routes, publishedReadmes };
}

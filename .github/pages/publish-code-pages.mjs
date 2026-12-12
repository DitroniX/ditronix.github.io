import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Marked } from 'marked';
import { resourceKind } from './scan-repository-directory.mjs';
import { publishPlatformIOArchives } from './platformio-projects.mjs';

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
const sourceLink = (url, text) => '<a href="' + escape(url) + '" target="_blank" rel="noopener noreferrer">' + escape(text) + '</a>';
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

function resourceSections(kind, documents) {
  const section = (label, files) => files.length
    ? '<h2>' + escape(label) + '</h2>' + list(files.map(({ href, name }) => pageLink(href, name))) : '';
  const pdfs = documents.filter(({ name }) => /\.pdf$/i.test(name));
  if (kind === 'datasheets') {
    const graphics = documents.filter(({ name }) => /\.(?:png|jpe?g|gif|webp|svg|bmp|tiff?)$/i.test(name));
    const other = documents.filter((document) => !pdfs.includes(document) && !graphics.includes(document));
    return section('PDF documents', pdfs) + section('Graphics', graphics) + section('Other documents', other);
  }
  const groups = [
    ['Europe (CE)', /\b(?:CE|RED|EU DoC)\b/i],
    ['United States (FCC)', /\bFCC\b/i],
    ['Canada (IC / ISED)', /\b(?:ISED|IC ID|IC Certification|IC RF|IC Report)\b|(?:-|_| )IC\.pdf$/i],
  ];
  const other = pdfs.filter(({ name }) => !groups.some(([, pattern]) => pattern.test(name)));
  return '<p>See each document for the equipment and scope it covers.</p>' +
    groups.map(([label, pattern]) => section(label, pdfs.filter(({ name }) => pattern.test(name)))).join('') +
    section('Other certification PDFs', other) + section('Other documents', documents.filter((file) => !pdfs.includes(file)));
}

export async function publishCodePages({ site, groups, directory, render, live, projectRoutes, projectNames = new Map(), referenceGuides = new Map() }) {
  const routes = ['/code/'];
  const catalogue = [];
  const publishedReadmes = new Map();
  const publishedExamples = new Map();
  const readmes = new Map();
  const examples = new Map();
  const resources = new Map();
  const releaseFiles = new Map();
  const projects = new Map(groups.map((group) => [group.repo, group]));
  for (const [, href, attributes] of directory.matchAll(/<a href="(https:\/\/github\.com\/DitroniX\/[\w.-]+\/blob\/[^"<>\s]+)"([^>]*)>/g)) {
    const file = new URL(href);
    const segments = file.pathname.split('/');
    const name = decodePath(segments.at(-1));
    const key = decodePath(file.pathname.slice(0, file.pathname.lastIndexOf('/')));
    if (readmeName.test(name) && (!readmes.has(key) || /\.md$/i.test(name))) readmes.set(key, segments.at(-1));
    const repo = segments[2];
    const group = projects.get(repo);
    const decoded = segments.map(decodePath);
    const branchStart = 4;
    const rootIndex = group ? branchStart + group.branch.split('/').length
      : decoded.findIndex((part, index) => index > branchStart && index < decoded.length - 1 && resourceKind(part));
    const root = decoded[rootIndex];
    if (root && rootIndex < decoded.length - 1 && resourceKind(root)) {
      const branch = decoded.slice(branchStart, rootIndex).join('/');
      if (!group) projects.set(repo, { repo, branch, paths: [] });
      if (!resources.has(repo)) resources.set(repo, new Map());
      const folders = resources.get(repo);
      if (!folders.has(root)) folders.set(root, []);
      if (!readmeName.test(name)) folders.get(root).push({ href, name });
    }
    if (attributes.includes(' data-code-resource=""')) {
      if (!releaseFiles.has(key)) releaseFiles.set(key, []);
      releaseFiles.get(key).push({ href, name });
    }
    if (attributes.includes(' data-code-example=""')) {
      if (!examples.has(key)) examples.set(key, []);
      examples.get(key).push({ href, name });
    }
  }

  const jobs = [];
  const markdownByUrl = new Map();
  const readMarkdown = (url) => {
    if (!markdownByUrl.has(url.href)) markdownByUrl.set(url.href, loadReadme(url).catch((error) => {
      console.warn(error.message + '; retaining the GitHub link.');
      return '';
    }));
    return markdownByUrl.get(url.href);
  };
  const descriptionsByUrl = new Map();
  const exampleDescriptions = (url) => {
    if (!descriptionsByUrl.has(url.href)) descriptionsByUrl.set(url.href, readMarkdown(url).then((markdown) => {
      const descriptions = new Map();
      for (const table of new Marked().lexer(markdown)) {
        if (table.type !== 'table' || !/^example(?: or folder)?$/i.test(table.header[0]?.text.trim()) ||
            !/^(?:what it provides|description)$/i.test(table.header[1]?.text.trim())) continue;
        for (const [example, description] of table.rows) {
          const link = example.tokens.find(({ type }) => type === 'link');
          const destination = link && URL.parse(link.href, url);
          if (!destination || destination.origin !== url.origin || !description.text.trim()) continue;
          const address = decodePath(destination.pathname);
          const key = readmeName.test(path.posix.basename(address))
            ? path.posix.dirname(address) + '/' : address.replace(/\/?$/, '/');
          descriptions.set(key, description.text.trim());
        }
      }
      return descriptions;
    }));
    return descriptionsByUrl.get(url.href);
  };
  const renderPublishedReadme = async (repo, branch, folders, file, route) => {
    if (!live || !file) return '';
    const branchRoot = raw + repo + '/' + encodePath(branch) + '/';
    const source = new URL(github + repo + '/blob/' + encodePath(branch) + '/' + encodePath(file));
    const url = new URL(encodePath(file), branchRoot);
    const markdown = await readMarkdown(url);
    if (!markdown) return '';
    const body = renderReadme(markdown, branchRoot, file, folders, repo);
    if (body.trim()) {
      const text = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16000);
      const resourceGuide = markdown.includes('<!-- ditronix-resource-guide -->');
      publishedReadmes.set(decodePath(source.pathname), { route, text, resourceGuide });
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

  for (const { repo, branch, paths } of projects.values()) {
    const docs = projectRoutes.get(repo);
    const aqil = docs === '/projects/aqil/';
    const project = projectNames.get(repo) ?? (aqil ? 'AQIL' : repo);
    const projectResources = resources.get(repo) ?? new Map();
    const references = referenceGuides.get(repo) ?? [];
    const referenceList = ({ links }) => list(links.map(({ href, label }) => pageLink(href, label)));
    const referenceNavigation = references.length
      ? '<section aria-label="Reference documents"><hr><p><strong>Reference documents</strong></p>' +
        (references.length === 1 ? referenceList(references[0]) : references.map((board) =>
          '<details><summary>' + escape(board.project) + '</summary>' + referenceList(board) + '</details>').join('')) +
        '</section>' : '';
    const folders = new Set([...paths, ...projectResources.keys()].filter(validFolder));
    if (!folders.size) continue;
    const platformio = new Map([...folders].filter((folder) =>
      examples.get('/DitroniX/' + repo + '/blob/' + branch + '/' + folder)
        ?.some(({ name }) => name.toLowerCase() === 'platformio.ini'))
      .map((folder) => [folder, { route: folderRoute(repo, folder) }]));
    const platformioFolders = [...platformio.keys()].sort((a, b) => b.length - a.length);
    const platformioReady = live && platformio.size ? publishPlatformIOArchives(repo, branch, platformio, site) : null;
    const repoRoute = folderRoute(repo);
    const indexLabel = project + (paths.length ? ' code index' : ' document index');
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
      return '<nav aria-label="' + escape(project + ' folders') + '"><p><strong>' + folderLink('', indexLabel) +
        '</strong></p>' + tree('') + '</nav>' + referenceNavigation;
    };
    routes.push(repoRoute);
    catalogue.push(pageLink(repoRoute, repo));
    jobs.push(() => writePage(repoRoute, indexLabel,
      '<p>' + pageLink(github + repo, 'GitHub repository') + (docs ? ' · ' + pageLink(docs, 'Project documentation') : '') + '</p>' +
      folderLinks(''), codeSidebar()));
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
      routes.push(route);
      jobs.push(async () => {
        const file = readme && folder + '/' + decodeURIComponent(readme);
        const introductory = '<p>' + pageLink(source, 'Browse source on GitHub')
          + (file ? ' · ' + pageLink(github + repo + '/blob/' + encodePath(branch) + '/' + encodePath(file), 'README on GitHub') : '') + '</p>';
        const body = await renderPublishedReadme(repo, branch, folders, file, route);
        const links = children.has(folder) ? '<h2>Code folders</h2>' + folderLinks(folder) : '';
        const parent = path.posix.dirname(folder);
        const parentReadme = readmes.get('/DitroniX/' + repo + '/blob/' + branch + '/' + parent);
        let overview = '';
        if (live && parentReadme) {
          const rawFolder = raw + repo + '/' + encodePath(branch) + '/';
          const indexUrl = new URL(encodePath(parent) + '/' + parentReadme, rawFolder);
          const descriptions = await exampleDescriptions(indexUrl);
          const destination = new URL(encodePath(folder) + '/', rawFolder);
          const description = descriptions.get(decodePath(destination.pathname));
          if (description) overview = '<p>' + escape(description) + '</p>';
        }
        const exampleFiles = examples.get(key) ?? [];
        const projectFolder = platformioFolders.find((root) => folder === root || folder.startsWith(root + '/'));
        const platformioProject = platformio.get(projectFolder);
        if (platformioProject) await platformioReady;
        const archive = folder === projectFolder && platformioProject?.archive
          ? '<p><a class="code-download" href="' + escape(platformioProject.archive) + '" download>Download PlatformIO project (ZIP)</a></p>' : '';
        const fileLinks = [];
        let inlineExample = '';
        for (const example of exampleFiles) {
          const { href, name } = example;
          const fallback = () => fileLinks.push(sourceLink(href, name));
          const arduino = /\.ino$/i.test(name);
          if (!live || /[/\\]/.test(name)) {
            fallback();
            continue;
          }
          const revision = platformioProject?.revision ?? branch;
          const url = raw + repo + '/' + encodePath(revision) + '/' + encodePath(folder + '/' + name);
          let bytes;
          let sketch;
          let displayNote = '';
          try {
            const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.length > 1_000_000) throw new Error('Unexpected source file size');
            if (!bytes.length) displayNote = '<p>This source file is empty.</p>';
            const decoded = new TextDecoder('utf-8').decode(bytes);
            const unreadable = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/g;
            const count = [...decoded.matchAll(unreadable)].length;
            if (count > Math.max(2, decoded.length * 0.01)) throw new Error('Unexpected source file format');
            if (count) {
              displayNote = '<p>Some characters are replaced in this preview. The download preserves the original file.</p>';
            }
            sketch = decoded.replace(unreadable, '\ufffd');
          } catch (error) {
            console.warn('Could not preview source file ' + url + ': ' + error.message + '; retaining the GitHub link.');
            fallback();
            continue;
          }
          const originalPilot = repo === 'ESPKite-ESP32-C6-SX1262-LoRa-RS485-60V-Relay' &&
            folder === 'Code/Arduino/ADC_DCV_Test' && name === 'ADC_DCV_Test.ino';
          const preview = originalPilot ? route + 'sketch/'
            : route + (arduino ? '_sketches/' : '_files/') + encodeURIComponent(name) + '/';
          const download = (originalPilot ? route : preview) + encodeURIComponent(name);
          const output = path.join(site, decodeURIComponent(download));
          await mkdir(path.dirname(output), { recursive: true });
          await writeFile(output, bytes);
          const downloadLabel = arduino ? 'Download .ino' : 'Download ' + name;
          const actions = '<a class="code-download" href="' + escape(download) + '" download="' + escape(name) + '">' +
            escape(downloadLabel) + '</a>' + sourceLink(href, 'View on GitHub');
          const code = displayNote + (/\.md$/i.test(name)
            ? renderReadme(sketch, raw + repo + '/' + encodePath(revision) + '/', folder + '/' + name, folders, repo)
            : '<pre tabindex="0"><code>' + escape(sketch) + '</code></pre>');
          await writePage(preview, name,
            overview + '<div class="code-actions">' + actions + pageLink(route, 'Back to example folder') + '</div>' +
            code, codeSidebar(folder));
          if (exampleFiles.length === 1) {
            inlineExample = '<section><h2>' + escape(name) + '</h2><div class="code-actions">' + actions + '</div>' + code + '</section>';
          } else {
            fileLinks.push(pageLink(preview, name));
          }
          routes.push(preview);
          publishedExamples.set(decodePath(new URL(href).pathname), preview);
        }
        const files = fileLinks.length ? '<h2>Example files</h2>' + list(fileLinks) : '';
        const resourcesHere = releaseFiles.get(key) ?? [];
        const resourceLinks = (label, entries) => entries.length
          ? '<h2>' + label + '</h2>' + list(entries.map(({ href, name }) => sourceLink(href, name))) : '';
        const resourceDocs = resourcesHere.filter(({ name }) => /\.(?:pdf|docx)$/i.test(name));
        const binaries = resourcesHere.filter((entry) => !resourceDocs.includes(entry));
        const releaseLabel = folder.split('/').includes('Archive') ? 'Archived release files' : 'Release files';
        const release = resourceLinks('Documents', resourceDocs) + resourceLinks(releaseLabel, binaries);
        const documents = projectResources.get(folder);
        const sourceKey = file && '/DitroniX/' + repo + '/blob/' + branch + '/' + file;
        const hasSourceIndex = publishedReadmes.get(sourceKey)?.resourceGuide || (aqil && body.trim());
        const index = documents && !hasSourceIndex ? resourceSections(resourceKind(folder), documents) : '';
        const footer = documents && !body.includes('STEM technology for the community')
          ? '<footer class="document-source-footer"><p>DitroniX · STEM technology for the community · ' + escape(project) + '</p></footer>' : '';
        await writePage(route, project + ' · ' + folder, overview + archive + introductory + inlineExample + body + index + links + files + release + footer, codeSidebar(folder));
      });
    }
  }

  for (let start = 0; start < jobs.length; start += 12) {
    await Promise.all(jobs.slice(start, start + 12).map((job) => job()));
  }
  await writePage('/code/', 'Code documentation', list(catalogue));
  console.log('Published ' + routes.length + ' code documentation and folder pages.');
  return { routes, publishedReadmes, publishedExamples };
}

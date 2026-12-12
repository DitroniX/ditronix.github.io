import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Marked } from 'marked';
import { extractDirectory, repositoryInventory } from './repository-inventory.mjs';
import { publishCodePages } from './publish-code-pages.mjs';
import { addWrenRoutes, layoutDocumentationTables, rewriteDocumentationLinks, wikiRoutes } from './documentation-links.mjs';

const origin = 'https://ditronix.github.io';
const shopLinks = (await readFile('.github/pages/shop-links.html', 'utf8')).trim();
const siteHeader = (await readFile('.github/pages/site-header.html', 'utf8')).replace('<!-- SHOP LINKS -->', shopLinks);
const [wikiRoot, site = 'site', repositoryRoot] = process.argv.slice(2);
const sources = wikiRoot ?? await mkdtemp(path.join(tmpdir(), 'ditronix-wikis-'));
const projects = JSON.parse((await readFile('.github/pages/projects.json', 'utf8')).replace(/^\uFEFF/, ''));
const brochureProjects = new Set(await readdir('brochures'));
const escape = (s) => s.replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);
const decode = (s) => {
  try { return decodeURIComponent(s); } catch { return s; }
};
const encodePath = (s) => s.split('/').map(encodeURIComponent).join('/');
const pageKey = (s) => s.replace(/[<>:"/\\|?*]/g, '').replaceAll(' ', '-').toLowerCase();
const external = ' target="_blank" rel="noopener"';
const holdFamily = 'Projects on Hold';
const archiveFamily = 'Archived Projects';
const holdBadge = '<span class="archive-badge">On Hold</span>';
const archiveBadge = '<span class="archive-badge">Archived</span>';
const cardGroups = new Map();
const sitemap = ['/', '/sitemap', '/repositories'];
const sitemapGroups = [];
const imageErrors = [];
const directImages = new Set();
let avoidedImageBytes = 0;

await mkdir(site, { recursive: true });
for (const name of await readdir('.')) {
  if (['assets', 'index.html', '404.html', 'sitemap.html', 'repositories.html', 'robots.txt'].includes(name) ||
      /^ditronix-.*\.(png|gif|webp)$/.test(name) || name === '.nojekyll') {
    await cp(name, path.join(site, name), { recursive: true });
  }
}

function shell(title, url, project, wiki, logos, navigation, body) {
  const projectBrand = logos.length
    ? '<a class="project-brand" href="./" aria-label="' + escape(project) + ' documentation home">' +
      logos.map(({ src, alt }) => '<img src="' + src + '" alt="' + escape(alt) + '">').join('') + '</a>'
    : '<a href="./">' + escape(project) + '</a>';
  return '<!doctype html><html lang="en-GB"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="script-src \'self\' https://www.googletagmanager.com; object-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
    '<title>' + escape(title) + ' | DitroniX</title><link rel="canonical" href="' + origin + url + '">' +
    '<link rel="stylesheet" href="/assets/project-wiki.css?v=hold-banner"><link rel="stylesheet" href="/assets/ditronix-theme.css?v=purple-links">' +
    '<link rel="stylesheet" href="/assets/document-print.css?v=page-url">' +
    '<script src="/assets/ditronix-theme.js"></script><script src="/assets/document-print.js" defer></script></head><body>' +
    '<header class="site-header"><nav aria-label="Project navigation">' +
    '<a class="site-logo" href="/" aria-label="DitroniX Documentation home"><img src="/ditronix-logo.png" alt="DitroniX"></a>' +
    projectBrand + '<div class="project-shop-links">' + shopLinks + '</div>' +
    '<a href="' + wiki + '"' + external + '>GitHub Wiki</a>' +
    '<div class="document-tools"><button class="document-print" type="button">Print</button><ditronix-theme></ditronix-theme></div></nav></header>' +
    '<main class="wiki-layout">' + navigation + '<article>' + layoutDocumentationTables(body) + '</article>' +
    '<footer class="document-print-footer"><a href="' + escape(origin + url) + '">' + escape(origin + url) +
    '</a><a href="https://ditronix.net/">ditronix.net</a></footer></main>' +
    '<ditronix-footer></ditronix-footer><script src="/assets/ditronix-footer.js?v=files-nav" defer></script></body></html>';
}

async function renderBrochure(slug, project, destination, wikiHref) {
  if (!brochureProjects.has(slug)) return { brochure: '', index: [] };
  const brochure = '/projects/' + slug + '/brochure/';
  const source = path.join('brochures', slug);
  await cp(source, path.join(destination, 'brochure'), { recursive: true });
  const html = await readFile(path.join(source, 'index.html'), 'utf8');
  const themed = html.replace(/<html\b([^>]*)>/i, '<html$1 data-theme="dark">')
    .replace('</title>', '</title><script src="/assets/ditronix-theme.js"></script>' +
      '<link rel="stylesheet" href="/assets/ditronix-theme.css?v=purple-links">' +
      '<link rel="stylesheet" href="/assets/product-brochure-theme.css">')
    .replace(/(<header\b[^>]*>\s*)(<a\b[^>]*>[\s\S]*?<\/a>)/i, (_, header, logo) =>
      header + '<div class="brochure-brand">' + logo + '<a class="button brochure-wiki no-print" href="' +
      escape(wikiHref) + '" aria-label="' + escape(project + ' Wiki') + '">Wiki</a></div>')
    .replace('</header>', '<ditronix-theme class="no-print"></ditronix-theme></header>');
  await writeFile(path.join(destination, 'brochure', 'index.html'), themed);
  const index = [{ title: project + ' Product Overview', url: origin + brochure,
    text: html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() }];
  for (const file of await readdir(source)) {
    if (/\.pdf$/i.test(file)) index.push({ title: project + ' A4 brochure (PDF)', url: origin + brochure + encodeURIComponent(file), text: 'Printable product overview.' });
  }
  return { brochure, index };
}

async function renderProject([slug, project, family, description, repo, { archived = false, onHold = false, brochureOnly = false } = {}]) {
  const route = '/projects/' + slug + '/';
  const destination = path.join(site, 'projects', slug);
  const repoUrl = 'https://github.com/DitroniX/' + repo;
  const wiki = repoUrl + '/wiki';
  const statusBadge = onHold ? holdBadge : archived ? archiveBadge : '';
  const inactive = onHold || archived;
  const { brochure, index: brochureIndex } = await renderBrochure(slug, project, destination, brochureOnly ? wiki : route);
  if (brochureOnly) {
    if (!brochure) throw new Error(project + ' brochure is missing');
    await writeFile(path.join(destination, 'search-index.json'), JSON.stringify({ project, pages: brochureIndex }));
    return { repo, project, family, description, route, repoUrl, wiki, cardImages: [], index: brochureIndex, brochure, brochureOnly, archived, onHold, statusBadge };
  }
  const source = path.join(sources, repo + '.wiki');
  if (!wikiRoot) execFileSync('git', ['clone', '--depth', '1', wiki.replace('/wiki', '.wiki') + '.git', source], { stdio: 'inherit' });
  await mkdir(path.join(destination, 'images'), { recursive: true });
  const entries = await readdir(source, { withFileTypes: true });
  const pages = new Map(entries.filter((entry) => entry.isFile() && /^[^_].*\.md$/i.test(entry.name))
    .map((entry) => {
      const name = entry.name.slice(0, -3);
      const stem = name.replace(/[<>:"/\\|?*]/g, '');
      return [name, {
        href: name === 'Home' ? './' : encodeURIComponent(stem),
        outputFile: name === 'Home' ? 'index.html' : stem + '.html',
        file: entry.name,
      }];
    }).sort(([a], [b]) => a.localeCompare(b, 'en-GB')));
  if (!pages.has('Home')) throw new Error(project + ' Wiki has no Home.md');
  const lookup = new Map([...pages].map(([name, page]) => [pageKey(name), page]));
  if (lookup.size !== pages.size) throw new Error(project + ' has colliding Wiki page names');
  const imageJobs = new Map();
  const logo = { 'ipem-s3-ai': 'IPEM S3-AI Logo.png', 'ipem-six': 'IPEM SIX Logo.png', espknack: 'ESPKnack Logo.png', ibem: 'IBEM Logo.png' }[slug];
  const logoImage = logo ? image(repoUrl + '/blob/main/' + encodePath('Datasheets and Information/' + logo)) : null;
  const logos = {
    epem: [
      { src: '/assets/project-logos/epem-e36.png', alt: 'EPEM ATM90E36' },
      { src: '/assets/project-logos/epem-e32.png', alt: 'EPEM ATM90E32' },
    ],
    espkite: [{ src: '/assets/project-logos/espkite.png', alt: project }],
    'ipem-plus': [{ src: '/assets/project-logos/ipem-plus.png', alt: project }],
    'ipem-nb-iot': [{ src: '/assets/project-logos/ipem-nb-iot.png', alt: project }],
    'ipem-pihat': [{ src: '/assets/project-logos/ipem-pihat.png', alt: project }],
  }[slug] ?? (logoImage ? [{ src: route + logoImage, alt: project }] : []);
  let homeImage = slug === 'aqil'
    ? image(repoUrl + '/blob/main/' + encodePath('Datasheets and Information/AQIL ESP32-C6 SX1262 LoRa Air Quality Monitor IoT Weather Station Board.png'))
    : undefined;

  function link(href) {
    if (href === wiki || href === wiki + '/') return './';
    const relative = href.startsWith(wiki + '/') ? href.slice(wiki.length + 1) : href;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(relative)) return href;
    const [name, ...anchor] = relative.split('#');
    const match = lookup.get(pageKey(decode(name).replace(/^\.\//, '').replace(/\.(?:md|html)$/i, '')));
    if (match) return match.href + (anchor.length ? '#' + anchor.join('#') : '');
    return inactive && name && name !== './' ? (URL.parse(href, wiki + '/')?.href ?? href) : href;
  }

  function image(href) {
    const url = URL.parse(href);
    let local;
    let remote = href;
    if (!url) local = decode(href.replace(/^[./]+/, ''));
    if (url?.hostname === 'raw.githubusercontent.com' && url.pathname.startsWith('/wiki/DitroniX/' + repo + '/')) {
      local = decode(url.pathname.slice(('/wiki/DitroniX/' + repo + '/').length));
    }
    let blob = url?.hostname === 'github.com' ? url.pathname.match(/^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/) : null;
    if (blob?.[2] === repo && /IPEM-Plus-Terminal-Connections\.png$/i.test(blob[4])) {
      blob[4] = blob[4].replace('IPEM-Plus-Terminal-Connections.png', 'IPEM%20Plus%20-%20Terminal%20Connections.png');
    }
    if (blob?.[2].startsWith('IPEM-SIX-') && /ATM90E36A%20Block%20Diagram\.png$/i.test(blob[4])) {
      blob[2] = 'IPEM-S3-AI-ESP32-S3-IoT-Ethernet-Mains-Power-Energy-Monitor';
    }
    if (blob) remote = 'https://raw.githubusercontent.com/' + blob.slice(1).join('/');
    const key = local ?? remote;
    if (imageJobs.has(key)) return imageJobs.get(key).href;
    const filename = createHash('sha256').update(key).digest('hex').slice(0, 16);
    const extension = (local ?? URL.parse(remote)?.pathname ?? '').match(/\.(png|jpe?g|gif|svg|webp|avif|ico)$/i)?.[0] ?? '';
    const output = 'images/' + filename + extension;
    const job = { href: output, key, local, remote, blob };
    imageJobs.set(key, job);
    return output;
  }

  function rewrite(html) {
    return html
      .replace(/<(script|iframe|object|style|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<(?:script|iframe|object|embed|form|input|base|meta|link)\b[^>]*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/<(img|a)\b[^>]*>/gi, (tag, element) => {
        const attribute = element.toLowerCase() === 'img' ? 'src' : 'href';
        return tag.replace(new RegExp('\\b' + attribute + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))', 'i'),
          (_, a, b, c) => {
            const href = (a ?? b ?? c).replaceAll('&amp;', '&');
            const safe = !/^(?:javascript|vbscript|data):/i.test(href.trim());
            const resolved = safe ? (attribute === 'src' ? image(href) : link(href)) : '#';
            return attribute + '="' + escape(resolved) + '"' +
              (attribute === 'href' && /^https?:\/\//.test(resolved) && !/\btarget\s*=/i.test(tag) ? external : '');
          });
      });
  }

  const markdown = new Marked({ gfm: true });
  const index = [];
  const sidebar = entries.find((entry) => /^_sidebar\.md$/i.test(entry.name));
  const footer = entries.find((entry) => /^_footer\.md$/i.test(entry.name));
  const renderedPages = [];
  const render = async (file) => {
    const contents = await readFile(path.join(source, file), 'utf8');
    const wikiLinks = contents.replace(/\[\[([^\]\n]+)\]\]/g, (_, value) => {
      const [label, target = label] = value.split('|');
      return '[' + label + '](' + encodeURI(target.replaceAll(' ', '-')) + ')';
    });
    return { contents, body: rewrite(await markdown.parse(wikiLinks)) };
  };
  const customTree = sidebar ? (await render(sidebar.name)).body : '';
  const projectFooter = footer ? (await render(footer.name)).body : '';

  for (const [name, page] of [['Home', pages.get('Home')], ...[...pages].filter(([name]) => name !== 'Home')]) {
    const { contents, body } = await render(page.file);
    if (name === 'Home') homeImage ??= [...imageJobs.values()].find(({ blob }) =>
      blob?.[2] === repo || (slug === 'espkite' && blob?.[2] === repo + 's'))?.href;
    const title = contents.match(/^# (.+)$/m)?.[1].trim() ?? (name === 'Home' ? project : name.replaceAll('-', ' '));
    const url = route + (name === 'Home' ? '' : page.href);
    const navigation = '<aside aria-label="Wiki page tree"><details open><summary>Wiki pages</summary>' + customTree +
      (brochure ? '<p><a href="' + brochure + '">Product brochure</a></p>' : '') +
      '<ul>' + [['Home', pages.get('Home')], ...[...pages].filter(([entry]) => entry !== 'Home')].map(([entry, target]) =>
        '<li><a href="' + target.href + '"' + (entry === name ? ' aria-current="page"' : '') + '>' +
        escape(entry === 'Home' ? 'Wiki Home' : entry.replaceAll('-', ' ')) + '</a></li>').join('') +
      '</ul></details></aside>';
    const headings = body.replace(/<h([1-6])>(.*?)<\/h\1>/gs, (_, level, value) => {
      const id = value.replace(/<[^>]*>/g, '').toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-');
      return '<h' + level + ' id="' + escape(id) + '">' + value + '</h' + level + '>';
    });
    const status = onHold && name === 'Home'
      ? '<div class="wiki-status-banner"><strong>Project on hold</strong><br>Development is paused and project details are subject to change.</div>'
      : statusBadge ? '<p>' + statusBadge + '</p>' : '';
    const article = status + (/<h1[\s>]/i.test(headings) ? '' : '<h1>' + escape(title) + '</h1>') + headings +
      '<footer class="document-source-footer">' + projectFooter + '<p><a href="' + wiki + '/' + encodeURIComponent(name) + '"' + external + '>Wiki source</a> · ' +
      '<a href="' + repoUrl + '"' + external + '>GitHub repository</a></p></footer>';
    renderedPages.push({
      filename: path.join(destination, page.outputFile),
      html: shell(title, url, project, wiki, logos, navigation, article),
    });
    index.push({ title: name === 'Home' ? project + ' documentation' : title, url: origin + url,
      text: body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() });
  }

  const directByPath = new Map();
  const unavailableImages = new Set();
  await Promise.all([...imageJobs.values()].map(async ({ href, key, local, remote, blob }) => {
    const output = path.join(destination, href);
    try {
      if (local && local.split(/[\\/]/).some((part) => part === '..')) throw new Error('Invalid Wiki image path');
      if (local) await cp(path.join(source, local), output);
      else {
        if (repositoryRoot && blob?.[1].toLowerCase() === 'ditronix') {
          try { await cp(path.join(repositoryRoot, blob[2], decode(blob[4])), output); return; } catch { /* Fetch from GitHub. */ }
        }
        const url = new URL(remote);
        const ditronixRaw = url.hostname === 'raw.githubusercontent.com' && /^\/ditronix\//i.test(url.pathname);
        if (url.protocol !== 'https:' ||
          !['raw.githubusercontent.com', 'github.com', 'user-images.githubusercontent.com', 'camo.githubusercontent.com',
            'private-user-images.githubusercontent.com', 'hackster.imgix.net', 'www.electricaltechnology.org',
            'cdn.shopify.com', 'ditronix.net'].includes(url.hostname)) throw new Error('Unrecognised image host');
        const download = async (location) => {
          const response = await fetch(location, { signal: AbortSignal.timeout(25000) });
          if (!response.ok) {
            const error = new Error('HTTP ' + response.status);
            error.status = response.status;
            throw error;
          }
          const bytes = Buffer.from(await response.arrayBuffer());
          const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
          if (!response.headers.get('content-type')?.startsWith('image/') && !png) {
            const error = new Error('Response is not an image');
            error.status = response.status;
            throw error;
          }
          return { bytes, response };
        };
        const { bytes, response } = await download(url).catch((error) => {
          // Reuse the same image from the current site when its source is temporarily unavailable.
          const transient = !error.status || error.status === 408 || error.status === 429 || error.status >= 500;
          const githubAttachment = url.hostname === 'github.com' && url.pathname.startsWith('/user-attachments/assets/');
          if (!transient && !ditronixRaw && !githubAttachment && url.hostname !== 'www.electricaltechnology.org') throw error;
          return download(origin + route + href).catch(() => { throw error; });
        });
        // Link only to verified raw files in DitroniX repositories. Keep copies of
        // Wiki attachments and any image recovered from the published site.
        if (!wikiRoot && ditronixRaw && response.url === url.href && response.headers.get('content-type')?.startsWith('image/')) {
          directByPath.set(href, url.href);
          directImages.add(url.href);
          avoidedImageBytes += bytes.length;
          return;
        }
        await writeFile(output, bytes);
      }
    } catch (error) {
      const message = project + ': ' + key + ' (' + error.message + ')';
      if (inactive) {
        unavailableImages.add(href);
        console.warn((onHold ? 'On-hold' : 'Archived') + ' image unavailable: ' + message);
      } else imageErrors.push(message);
    }
  }));
  await Promise.all(renderedPages.map(({ filename, html }) =>
    writeFile(filename, html.replace(/(<img\b[^>]*?\ssrc=")([^"]+)("[^>]*>)/gi, (tag, prefix, src, suffix) => {
      const imagePath = src.startsWith(route) ? src.slice(route.length) : src;
      if (unavailableImages.has(imagePath)) {
        const alt = tag.match(/\balt="([^"]*)"/i)?.[1]?.trim();
        return '<span class="archived-image-unavailable">Image unavailable' + (alt ? ' (' + alt + ')' : '') + '</span>';
      }
      const direct = directByPath.get(imagePath);
      return direct ? prefix + escape(direct) + suffix : tag;
    }))));
  if (unavailableImages.has(homeImage)) homeImage = undefined;
  const cardImages = logos.length
    ? logos.map(({ src, alt }) => ({ src: directByPath.get(src.slice(route.length)) ?? src, alt }))
    : homeImage ? [{ src: directByPath.get(homeImage) ?? route + homeImage, alt: '' }] : [];
  index.push(...brochureIndex);
  await writeFile(path.join(destination, 'search-index.json'), JSON.stringify({ project, pages: index }));
  console.log(project + ': ' + pages.size + ' pages, ' + imageJobs.size + ' images');
  return { repo, project, family, description, route, repoUrl, wiki, cardImages, index, brochure, archived, onHold, statusBadge,
    pages: new Map([...pages].map(([name, page]) => [name, page.href])) };
}

const publishedProjects = await Promise.all(projects.map(renderProject));
const directory = await repositoryInventory(!wikiRoot);
const { groups } = extractDirectory(directory);
const directoryHiddenRepos = new Set(['ditronix', 'ditronix.github.io']);
const codeGroups = groups.filter(({ repo }) => !directoryHiddenRepos.has(repo.toLowerCase()));
const directoryCardPattern = /<section class="ditronix-doc-project">[\s\S]*?<\/section>/g;
const publicDirectory = directory.replace(directoryCardPattern, (card) => {
  const repo = card.match(/href="https:\/\/github\.com\/DitroniX\/([\w.-]+)"/i)?.[1];
  return directoryHiddenRepos.has(repo?.toLowerCase()) ? '' : card;
});
const wikiPageTotal = [...publicDirectory.matchAll(/<ul class="ditronix-doc-wiki-links">([\s\S]*?)<\/ul>/g)]
  .reduce((total, [, rows]) => total + [...rows.matchAll(/<li>/g)].length, 0);
const codeFolderTotal = codeGroups.reduce((total, group) => total + group.paths.length, 0);
const repositoryPdfTotal = new Set([...publicDirectory.matchAll(/ data-pdf="([^"]+)"/g)].map(([, hash]) => hash)).size;
const codeExampleTotal = [...publicDirectory.matchAll(/ data-code-example=""/g)].length;
const withCode = new Set(codeGroups.map(({ repo }) => repo));
const projectCode = new Map(publishedProjects.filter(({ repo }) => withCode.has(repo))
  .map(({ route, repo }) => [route, '/code/' + encodeURIComponent(repo) + '/']));
const codeProjectRoutes = new Map(publishedProjects.map(({ repo, route, brochureOnly, brochure }) =>
  [repo, brochureOnly ? brochure : route]));
const wrenRepo = 'WREN-Recliner-Linear-Motor-Controller-IoT-Home-Automation';
const projectNames = new Map(publishedProjects.map(({ repo, project }) => [repo, project]));
codeProjectRoutes.set(wrenRepo, '/' + wrenRepo + '/documentation');
projectNames.set(wrenRepo, 'WREN C5');
const referenceTypes = [
  [/-CT-Clamps$/i, () => 'CT clamps'],
  [/-Rogowski-Coils$/i, () => 'Rogowski coils'],
  [/^ATM90E3[26][A-Z]*-firmware-example-values$/i, (name) => name.split('-')[0] + ' firmware example values'],
  [/^ATM90E3[26][A-Z]*(?:-ATM90E3[26][A-Z]*)?-Registers$/i, (name) =>
    name.replace(/-Registers$/i, '').replaceAll('-', ' / ') + ' register reference'],
];
const referencesByProject = new Map();
for (const { project, route, pages } of publishedProjects) {
  if (!pages) continue;
  const links = referenceTypes.flatMap(([pattern, label]) => [...pages]
    .filter(([name]) => pattern.test(name))
    .map(([name, href]) => ({ label: label(name), href: route + href })));
  if (links.some(({ label }) => label === 'CT clamps') && links.some(({ label }) => label === 'Rogowski coils')) {
    referencesByProject.set(route, { project, links });
  }
}
const pihat = referencesByProject.get('/projects/ipem-pihat/');
const sharedE36Registers = referencesByProject.get('/projects/ipem-s3-ai/')?.links.find(({ label }) =>
  label === 'ATM90E36A register reference');
if (pihat && sharedE36Registers && !pihat.links.some(({ label }) => label.endsWith('register reference'))) {
  pihat.links.push(sharedE36Registers);
}
const firmwareBoards = new Map([
  ['/projects/flex/', ['/projects/epem/']],
  ['/projects/flix/', ['/projects/ipem-six/', '/projects/ipem-plus/', '/projects/ipem-nb-iot/', '/projects/ipem-pihat/']],
]);
const referenceGuides = new Map([...codeProjectRoutes].map(([repo, route]) => [repo,
  (firmwareBoards.get(route) ?? [route]).map((board) => referencesByProject.get(board)).filter(Boolean)]));
const { routes: codeRoutes, publishedReadmes, publishedExamples } = await publishCodePages({
  site, groups: codeGroups, directory, render: shell, live: !wikiRoot, projectRoutes: codeProjectRoutes,
  projectNames, referenceGuides,
});
sitemap.push(...codeRoutes);
sitemapGroups.push('<section><h2><a href="/code/">Code documentation</a></h2></section>');
const storefrontProjects = publishedProjects.map(({ project, route, brochure, brochureOnly }) => ({
  title: project,
  documentation: brochureOnly ? null : origin + route,
  brochure: brochure ? origin + brochure : null,
}));
const wrenOverview = origin + '/' + wrenRepo + '/';
storefrontProjects.push({ title: 'WREN C5', documentation: wrenOverview, brochure: wrenOverview });
await writeFile(path.join(site, 'project-sitemap.json'), JSON.stringify(storefrontProjects));
for (const result of publishedProjects) {
  const { repo, project, family, description, route, repoUrl, cardImages, index, brochure, brochureOnly, archived, onHold, statusBadge } = result;
  const section = onHold ? holdFamily : archived ? archiveFamily : family;
  const card = '<article class="project-card" data-search-index="' + route + 'search-index.json">' +
    (cardImages.length ? '<div class="project-card-artwork">' +
      cardImages.map(({ src, alt }) => '<img src="' + escape(src) + '" alt="' + escape(cardImages.length > 1 ? alt : '') + '">').join('') + '</div>' : '') +
    '<div><h3>' + escape(project) + (statusBadge ? ' ' + statusBadge : '') + '</h3>' +
    (description ? '<p>' + escape(description) + '</p>' : '') + '</div>' +
    '<nav aria-label="' + escape(project) + ' links">' + (brochure ? '<a href="' + brochure + '">Brochure</a> ' : '') +
    (brochureOnly ? '' : '<a href="' + route + '" aria-label="' + escape(project) + ' public Wiki" data-public-wiki>Wiki</a> ') +
    (withCode.has(repo) ? '<a href="/code/' + encodeURIComponent(repo) + '/">Code docs</a> ' : '') +
    '<a href="' + repoUrl + '"' + external + ' aria-label="' + escape(project) + ' GitHub repository (opens in a new tab)">GitHub</a></nav></article>';
  if (!cardGroups.has(section)) cardGroups.set(section, []);
  cardGroups.get(section).push(card);
  sitemap.push(...index.map(({ url }) => url.slice(origin.length)));
  sitemapGroups.push('<section><h2><a href="' + (brochureOnly ? brochure : route) + '">' + escape(project) + '</a></h2><ul>' +
    index.map(({ title, url }) => '<li><a href="' + url + '">' + escape(title) + '</a></li>').join('') + '</ul></section>');
}

if (imageErrors.length) throw new Error('Broken Wiki images:\n' + imageErrors.sort().join('\n'));
console.log('Linked ' + directImages.size + ' GitHub images directly, avoiding ' +
  (avoidedImageBytes / 1_000_000).toFixed(1) + ' MB in the Pages upload.');
const publicWikiRoutes = wikiRoutes(publishedProjects.filter(({ brochureOnly }) => !brochureOnly));
const wrenPaths = wikiRoot ? [] : await addWrenRoutes(publicWikiRoutes);
const publishedPaths = [...new Set([...sitemap, ...wrenPaths])].filter((pathname) =>
  pathname !== '/' && pathname !== '/repositories' && !/\/sitemap(?:\.html)?$/.test(pathname));
const brochureTotal = publishedPaths.filter((pathname) => /\.pdf$/i.test(pathname)).length;
const countFormat = new Intl.NumberFormat('en-GB');
const librarySummary = [
  [[...publicDirectory.matchAll(directoryCardPattern)].length, 'project'],
  [publishedPaths.length - brochureTotal, 'documentation page'],
  [brochureTotal, 'brochure'],
  [repositoryPdfTotal, 'PDF document'],
  [wikiPageTotal, 'wiki page'],
  [codeFolderTotal, 'code folder'],
  [codeExampleTotal, 'code example'],
].map(([count, label]) => '<strong>' + countFormat.format(count) + '</strong> ' + label + (count === 1 ? '' : 's')).join(' · ');

const trailingFamilies = [holdFamily, archiveFamily];
for (const [file, sections] of [
  ['index.html', [...cardGroups].sort(([a], [b]) => trailingFamilies.indexOf(a) - trailingFamilies.indexOf(b)).flatMap(([family, cards]) => {
    const section = '<section class="project-family"' + (family === archiveFamily ? ' id="archived-projects"' : family === holdFamily ? ' id="projects-on-hold"' : '') +
      '><h2>' + escape(family) +
      '</h2>' +
      (family === archiveFamily ? '<p>These projects are no longer actively maintained. Documentation and code are available for reference.</p>' : '') +
      (family === holdFamily ? '<p>Development is currently paused. Documentation and code are available for reference.</p>' : '') +
      '<div class="project-grid">' + cards.join('\n') + '</div></section>';
    return family === 'Energy Monitors' ? [section, '<!-- MOTOR CONTROLLERS -->'] : [section];
  })],
  ['sitemap.html', sitemapGroups],
]) {
  const target = path.join(site, file);
  const template = await readFile(target, 'utf8');
  const motorControllers = /<!-- MOTOR CONTROLLERS START -->([\s\S]*?)<!-- MOTOR CONTROLLERS END -->/;
  const motorSection = template.match(motorControllers)?.[1] ?? '';
  await writeFile(target, template.replace('<!-- SITE HEADER -->', () => siteHeader.replace('<!-- PAGE TITLE -->', 'DitroniX Project Documentation'))
    .replace('<!-- LIBRARY SUMMARY -->', librarySummary)
    .replace(motorControllers, '').replace('<!-- PROJECTS -->',
    () => sections.join('\n').replace('<!-- MOTOR CONTROLLERS -->', () => motorSection)));
}
await writeFile(path.join(site, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  sitemap.map((url) => '  <url><loc>' + escape(origin + url) + '</loc></url>').join('\n') + '\n</urlset>\n');

const publishedCodeRoutes = new Set(codeRoutes);
const repositoryBadges = new Map(publishedProjects.map(({ repo, statusBadge }) => [repo, statusBadge]));
const markedDirectory = publicDirectory.replace(directoryCardPattern, (card) => {
  const repo = card.match(/href="https:\/\/github\.com\/DitroniX\/([\w.-]+)"/)?.[1];
  const route = '/code/' + encodeURIComponent(repo) + '/';
  const clean = card.replaceAll(' ' + archiveBadge, '').replaceAll(' ' + holdBadge, '')
    .replace(/<a\b([^>]*class="ditronix-support-contact"[^>]*)>(?:Repository|GitHub)<\/a>/,
      '<a$1 data-github-repository>GitHub</a>')
    .replace(/<a href="([^"]+)"([^>]*class="ditronix-support-contact"[^>]*)>Code(?: on GitHub)?<\/a>/,
      (link, href, attributes) => publishedCodeRoutes.has(route)
        ? '<a href="' + route + '" data-code-source="' + href + '"' +
          attributes.replace(/\s+(?:target|rel)="[^"]*"/g, '') + '>Code Docs</a>'
        : link.replace(/>Code<\/a>$/, '>Code on GitHub</a>'));
  const badge = repositoryBadges.get(repo);
  return badge ? clean.replace('</h5>', ' ' + badge + '</h5>') : clean;
});
const directoryPage = path.join(site, 'repositories.html');
const directoryTemplate = await readFile(directoryPage, 'utf8');
await writeFile(directoryPage, directoryTemplate
  .replace('<!-- SITE HEADER -->', () => siteHeader.replace('<!-- PAGE TITLE -->', 'Files and Code Folders'))
  .replace('<!-- LIBRARY SUMMARY -->', librarySummary)
  .replace('<!-- REPOSITORY INVENTORY -->', () => markedDirectory.replace(
    /<a href="(https:\/\/github\.com\/DitroniX\/[\w.-]+\/blob\/[^"<>\s]+)"([^>]*)>/g,
    (anchor, href, attributes) => {
      const sourcePath = decode(new URL(href).pathname);
      const readme = publishedReadmes.get(sourcePath);
      const example = publishedExamples.get(sourcePath);
      if (!readme && !example) return anchor;
      const localAttributes = attributes.replace(/\s+(?:target|rel)="[^"]*"/g, '');
      if (example) return '<a href="' + escape(example) + '" data-example-source="' + escape(href) + '"' + localAttributes + '>';
      return '<a href="' + escape(readme.route) + '" data-readme-source="' + escape(href) +
        '" data-readme-text="' + escape(encodeURIComponent(readme.text.toWellFormed())) + '"' + localAttributes + '>';
    })));

const wikiOutputFiles = new Map(publishedProjects.filter(({ brochureOnly }) => !brochureOnly)
  .flatMap(({ route, pages }) => [...pages].filter(([name]) => name !== 'Home')
    .map(([, href]) => [decode(route + href), decode(route + href) + '.html'])));
const codePages = new Map(codeRoutes.map((route) => [decodeURIComponent(route).toLowerCase(), route]));
const codeFiles = new Map([...publishedExamples].map(([source, route]) => {
  const [, , repo, , ...file] = source.split('/');
  return [repo.toLowerCase() + '/' + file.join('/'), route];
}));
const versionedAssets = await Promise.all([
  'ditronix-footer.js', 'product-brochure-theme.css', 'ditronix-theme.css',
  'ditronix-site-layout.css', 'project-wiki.css', 'documentation-search.css', 'documentation-search.js', 'repository-directory.css', 'repository-directory.js', 'document-share.css', 'document-share.js',
].map(async (file) => {
  const version = createHash('sha256').update(await readFile(path.join('assets', file))).digest('hex').slice(0, 12);
  return ['/assets/' + file, version];
}));
const checkedPaths = new Map();
let rewritten = 0;
const htmlFiles = (await readdir(site, { recursive: true })).filter((name) => name.endsWith('.html'));
const htmlPaths = new Set(htmlFiles.map((file) => '/' + file.split(path.sep).join('/')));
const wrenPages = new Set(wrenPaths.filter((pathname) => !/\.pdf$/i.test(pathname))
  .map((pathname) => pathname.replace(/\.html$/i, '')));
for (const file of htmlFiles) {
  const url = new URL(file.split(path.sep).join('/'), origin);
  const filename = path.join(site, file);
  const original = await readFile(filename, 'utf8');
  let html = original.replace(/<ditronix-theme\b[^>]*><\/ditronix-theme>/i, (theme) =>
    '<div class="document-share-tools"><button class="document-share" type="button" data-document-share>' +
    '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' +
    '<path d="m8.6 13.5 6.8 4m0-11-6.8 4"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/>' +
    '<circle cx="18" cy="19" r="3"/></svg>Share</button>' +
    '<span role="status" data-document-share-status></span>' + theme + '</div>');
  if (html !== original) {
    html = html.replace(/<\/head>|(?=<body\b)/i, (boundary) =>
      '<link rel="stylesheet" href="/assets/document-share.css">' +
      '<script src="/assets/document-share.js" defer></script>' + boundary);
  }
  for (const [asset, version] of versionedAssets) {
    html = html.replaceAll(/(\/assets\/(?:ditronix-footer\.js|product-brochure-theme\.css|ditronix-theme\.css|ditronix-site-layout\.css|project-wiki\.css|documentation-search\.(?:css|js)|repository-directory\.(?:css|js)|document-share\.(?:css|js)))(?:\?[^"]*)?(?=")/g,
      (reference, pathname) => pathname === asset ? asset + '?v=' + version : reference);
  }
  if (url.pathname === '/repositories.html' || url.pathname.startsWith('/projects/') || url.pathname.startsWith('/code/')) {
    const updated = rewriteDocumentationLinks(html, publicWikiRoutes, url.pathname === '/repositories.html' ? undefined : codePages, codeFiles);
    html = updated.html;
    rewritten += updated.count;
  }
  if (url.pathname.startsWith('/projects/')) {
    const projectRoute = url.pathname.split('/').slice(0, 3).join('/') + '/';
    const code = projectCode.get(projectRoute);
    if (code) html = html.replace('>GitHub Wiki</a>', '>GitHub Wiki</a><a href="' + code + '">Code docs</a>');
  }
  html = html.replace(/<a\b[^>]*>/gi, (tag) => {
    if (/\sdownload(?:\s|=|>)/i.test(tag)) return tag;
    return tag.replace(/(\bhref\s*=\s*)(["'])([^"']+)\2/i, (attribute, prefix, quote, href) => {
      if (!/\.html(?:[?#]|$)/i.test(href)) return attribute;
      const target = URL.parse(href.replaceAll('&amp;', '&'), url);
      if (target?.origin !== origin) return attribute;
      const pathname = target.pathname.replace(/\/index\.html$/i, '/').replace(/\.html$/i, '');
      if (!htmlPaths.has(decode(target.pathname)) && !wrenPages.has(pathname)) return attribute;
      return prefix + '"' + escape(pathname + target.search + target.hash) + '"';
    });
  });
  if (html !== original) await writeFile(filename, html);
  for (const [, reference] of html.matchAll(/<(?:a|img)\b[^>]*?\b(?:href|src)="([^"]+)"/gi)) {
    const linked = URL.parse(reference.replaceAll('&amp;', '&'), url);
    if (linked?.origin !== origin || linked.pathname.startsWith('/WREN-Recliner-')) continue;
    const pathname = decode(linked.pathname);
    const filename = wikiOutputFiles.get(pathname) ??
      (pathname.endsWith('/') ? pathname + 'index.html' : htmlPaths.has(pathname + '.html') ? pathname + '.html' : pathname);
    if (!checkedPaths.has(filename)) checkedPaths.set(filename, file);
  }
}
await Promise.all([...checkedPaths].map(async ([filename, file]) => {
  try { await access(path.join(site, filename)); }
  catch { throw new Error(file + ' links to a missing output file: ' + filename); }
}));
console.log('Verified ' + checkedPaths.size + ' local page and image paths.');
console.log('Routed ' + rewritten + ' legacy guide links to public documentation.');

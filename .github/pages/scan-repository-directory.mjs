import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const owner = 'DitroniX';
const github = `https://github.com/${owner}`;
const ignored = /(?:^|\/)(?:\.[^/]+|node_modules|__pycache__|dist|build|vendor)(?:\/|$)/i;
const textDocument = /\.(?:md|markdown|mdx|rst|adoc|asciidoc|html?|textile|mediawiki|org|creole|rdoc|txt)$/i;
const graphic = /\.(?:png|jpe?g|gif|webp|svg|bmp|tiff?)$/i;
export function resourceKind(folder) {
  if (/^certification(?: documents)?$/i.test(folder)) return 'certification';
  if (/^data[ -]?sheets?(?: and information)?$/i.test(folder)) return 'datasheets';
  return null;
}
const codeSource = /\.(?:ino|pde|c|cc|cpp|cxx|h|hh|hpp|hxx|inc|ipp|tpp|py|ulp|asm|s|ld|bas|lua|js|mjs|ts|java|kt|sh|ps1|yaml|yml|ini|toml|json)$/i;
const wrenRepo = 'WREN-Recliner-Linear-Motor-Controller-IoT-Home-Automation';
const wrenResource = /^Code\/WREN C5 (?:BLE Demo|Home)\/.+\.(?:apk|msi|exe|dll|bin|zip|pdf|docx)$/i;
const wrenGuide = /^Code\/WREN C5 (?:BLE Demo|Home)\/Documents\/(?!readme\.)[^/]+\.md$/i;
const conventionalCodeRoot = /^(?:code|examples|arduino(?:ide)?|platformio|freertos|firmware|sdk|src)$/i;
const codeRoots = { Eagle: ['Files/User Language Programs (ulp)'], 'Home-Assistant-Dev': ['components', 'YAML Examples'] };
const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const encodePath = (value) => value.split('/').map((part) => encodeURIComponent(part)
  .replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');
const link = (url, name, attributes = '') => `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer"${attributes}>${escape(name)}</a>`;
const getJson = async (url) => {
  const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'DitroniX-DXAdmin' }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`GitHub repository inventory returned HTTP ${response.status}.`);
  return response.json();
};

async function listRepositories() {
  const repos = [];
  for (let page = 1; ; page++) {
    const data = await getJson(`https://api.github.com/users/${owner}/repos?type=owner&per_page=100&page=${page}`);
    if (!Array.isArray(data)) throw new Error('GitHub returned an unexpected repository inventory.');
    repos.push(...data.filter((repo) => !repo.private && repo.owner?.login.toLowerCase() === owner.toLowerCase()));
    if (data.length < 100) break;
  }
  if (!repos.length || new Set(repos.map((repo) => repo.name)).size !== repos.length) throw new Error('GitHub returned an empty or duplicate repository inventory.');
  return repos.sort((a, b) => a.name.localeCompare(b.name));
}

async function git(dir, ...args) {
  const tls = process.platform === 'win32' ? ['-c', 'http.sslBackend=schannel'] : [];
  return exec('git', [...tls, '-c', 'credential.helper=', '-c', 'core.quotepath=false', ...args], {
    cwd: dir, windowsHide: true, timeout: 90000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  });
}

async function readTree(dir, name, ref) {
  const work = await mkdtemp(path.join(dir, 'repo-'));
  await git(work, 'init', '--bare', '--quiet');
  await git(work, 'fetch', '--quiet', '--no-tags', '--depth=1', '--filter=blob:none', `${github}/${name}.git`, ref);
  const { stdout } = await git(work, 'ls-tree', '-rtz', 'FETCH_HEAD');
  return stdout.split('\0').filter(Boolean).map((entry) => {
    const tab = entry.indexOf('\t');
    const [, type, hash] = entry.slice(0, tab).split(' ');
    return { type, hash, path: entry.slice(tab + 1) };
  });
}

function baselineFromHtml(html) {
  const repos = new Map();
  for (const [section] of html.matchAll(/<section class="ditronix-doc-project">[\s\S]*?<\/section>/g)) {
    const name = section.match(/href="https:\/\/github\.com\/DitroniX\/([\w.-]+)"/)?.[1];
    if (!name) throw new Error('A live repository card has an unrecognised URL.');
    const links = [...section.matchAll(/href="(https:\/\/github\.com\/DitroniX\/[^" ]+)"/g)].map((match) => match[1]);
    repos.set(name, new Set(links.filter((url) => /\/blob\/|\/wiki\//.test(url))));
  }
  if (!repos.size) throw new Error('Could not read the current public GitHub directory.');
  const code = html.match(/<script type="application\/json" class="ditronix-doc-code-index">\s*([\s\S]*?)\s*<\/script>/);
  if (!code) throw new Error('Could not read the current code folder index.');
  for (const group of JSON.parse(code[1])) {
    const links = repos.get(group.repo);
    if (!links) throw new Error(`Code folder index has no repository card for ${group.repo}.`);
    for (const folder of group.paths) links.add(`${github}/${group.repo}/tree/${encodePath(group.branch)}/${encodePath(folder)}`);
  }
  return repos;
}

async function inventory(repo, dir, baseline) {
  const { name, default_branch: branch } = repo;
  if (!/^[a-zA-Z0-9_.-]+$/.test(name) || ['.', '..'].includes(name) || !branch) throw new Error(`Invalid repository metadata for ${name}.`);
  const tree = await readTree(dir, name, `refs/heads/${branch}`);
  const roots = [...(codeRoots[name] ?? []), ...tree.filter((file) =>
    file.type === 'tree' && conventionalCodeRoot.test(file.path)).map(({ path }) => path)];
  const inCode = (file) => roots.some((root) => file.path === root || file.path.startsWith(root + '/'));
  // Keep Android module links and release docs, but omit their internal source sets.
  const androidSourceRoots = tree
    .filter((file) => file.type === 'blob' && /(?:^|\/)src\/main\/AndroidManifest\.xml$/.test(file.path))
    .map((file) => file.path.slice(0, -'/main/AndroidManifest.xml'.length));
  const isIndexable = (file) => !ignored.test(file.path)
    && !androidSourceRoots.some((root) => file.path === root || file.path.startsWith(root + '/'));
  const paths = tree.filter((file) => file.type === 'tree' && isIndexable(file)
    && inCode(file)).map((file) => file.path);
  const isWrenResource = (file) => name === wrenRepo && wrenResource.test(file.path);
  const isWrenGuide = (file) => name === wrenRepo && wrenGuide.test(file.path);
  const docs = tree.filter((file) => file.type === 'blob' && isIndexable(file)
    && (textDocument.test(file.path) || /(?:\.pdf|\/readme)$/i.test(file.path) || isWrenResource(file) || (inCode(file) && codeSource.test(file.path))
      || (file.path.includes('/') && resourceKind(file.path.split('/')[0]) === 'datasheets' && graphic.test(file.path)))
    && !/(?:^|\/)(?:CMakeLists|requirements)\.txt$/i.test(file.path));
  let wiki = [];
  let wikiUnavailable = false;
  if (repo.has_wiki) {
    try {
      wiki = (await readTree(dir, `${name}.wiki`, 'HEAD')).filter((file) => file.type === 'blob' && textDocument.test(file.path)
        && !/(?:^|\/)_(?:Sidebar|Footer)\./i.test(file.path));
    } catch (error) {
      const previousWiki = [...(baseline.get(name) ?? [])].some((url) => url.includes('/wiki/'));
      if (previousWiki || !/repository not found|could not read Username|couldn't find remote ref HEAD/i.test(error.stderr ?? '')) throw error;
      wikiUnavailable = true;
    }
  }
  const base = `${github}/${name}`;
  const branchUrl = encodePath(branch);
  const code = paths.length ? `${base}/tree/${branchUrl}/${encodePath(paths[0])}` : null;
  const links = new Set(paths.map((folder) => `${base}/tree/${branchUrl}/${encodePath(folder)}`));
  for (const file of docs) {
    file.url = `${base}/blob/${branchUrl}/${encodePath(file.path)}`;
    file.codeExample = inCode(file) && (codeSource.test(file.path) || isWrenGuide(file));
    file.codeResource = isWrenResource(file);
    links.add(file.url);
  }
  for (const file of wiki) {
    const title = file.path.replace(/\.[^.]+$/, '');
    file.url = title === 'Home' ? `${base}/wiki` : `${base}/wiki/${encodePath(title.replaceAll(' ', '-'))}`;
    if (title !== 'Home') links.add(file.url);
  }
  return { name, branch, base, code, paths, docs, wiki, hasWiki: repo.has_wiki, wikiUnavailable, links };
}

function renderDocuments(files) {
  const group = { folders: new Map(), files: [], count: 0 };
  for (const file of files) {
    const parts = file.path.split('/');
    const name = parts.pop();
    let node = group;
    node.count++;
    for (const part of parts) {
      if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), files: [], count: 0 });
      node = node.folders.get(part);
      node.count++;
    }
    node.files.push({ ...file, name });
  }
  function rows(node) {
    const folders = [...node.folders].map(([name, folder]) => `<li><details><summary><strong>${escape(name)}</strong> (<strong>${folder.count}</strong>)</summary><ul class="ditronix-doc-branch">${rows(folder)}</ul></details></li>`);
    const files = node.files.map((file) => {
      const attributes = file.codeExample ? ' data-code-example=""'
        : /\.pdf$/i.test(file.path) ? ` data-pdf="${escape(file.hash)}"` : '';
      return `<li>${link(file.url, file.name, attributes + (file.codeResource ? ' data-code-resource=""' : ''))}</li>`;
    });
    return [...folders, ...files].join('\n');
  }
  return rows(group);
}

function renderCard(repo) {
  const button = ' class="ditronix-support-contact"';
  const buttons = [link(repo.base, 'Repository', button), link(`${repo.base}/wiki`, 'Wiki', button)];
  if (repo.code) buttons.push(link(repo.code, 'Code', button));
  const wikiRows = repo.wiki.map((file) => `<li>${link(file.url, file.path.replace(/\.[^.]+$/, ''))}</li>`).join('\n');
  return `<section class="ditronix-doc-project">
<h5 aria-level="2" style="overflow-wrap: anywhere;"><strong>${escape(repo.name)}</strong></h5>
<div style="padding-inline-start: 1em; overflow-wrap: anywhere;">
<div style="display:flex;flex-wrap:wrap;gap:.4em .6em;margin-block:.35em .75em;">${buttons.join(' ')}</div>
<div class="ditronix-doc-details">
<details><summary>Repository documents and code (<strong>${repo.docs.length}</strong>)</summary><ul class="ditronix-doc-branch">${renderDocuments(repo.docs)}</ul></details>
<details><summary style="cursor: pointer;">Wiki pages (<strong>${repo.wiki.length}</strong>)</summary><ul class="ditronix-doc-wiki-links">${wikiRows}</ul></details>
</div>
</div>
</section>\n`.replaceAll('{%', '&#123;%').replaceAll('{{', '&#123;{');
}

export async function scanDirectory(previous) {
  const baseline = baselineFromHtml(previous);
  const repos = await listRepositories();
  const work = await mkdtemp(path.join(tmpdir(), 'ditronix-repository-inventory-'));
  try {
    const rows = [];
    for (let start = 0; start < repos.length; start += 4) {
      const batch = await Promise.allSettled(repos.slice(start, start + 4).map((repo) => inventory(repo, work, baseline)));
      const failed = batch.flatMap((result, offset) => {
        const detail = result.status === 'rejected'
          ? (result.reason.stderr || result.reason.message || '').trim().split(/\r?\n/).at(-1) : '';
        return result.status === 'rejected' ? [repos[start + offset].name + ' (' + detail + ')'] : [];
      });
      if (failed.length) throw new Error('Incomplete GitHub inventory: ' + failed.join(', '));
      rows.push(...batch.map(({ value }) => value));
    }
    const codeIndex = rows.filter((repo) => repo.paths.length).map(({ name, branch, paths }) => ({ repo: name, branch, paths }));
    const codeJson = JSON.stringify(codeIndex).replaceAll('<', '\\u003c');
    const cards = rows.map(renderCard).join('');
    const html = cards + '<script type="application/json" class="ditronix-doc-code-index">\n' + codeJson + '\n</script>\n';
    return { html, count: rows.length, wikiPages: rows.reduce((count, repo) => count + repo.wiki.length, 0),
      codeFolders: rows.reduce((count, repo) => count + repo.paths.length, 0) };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

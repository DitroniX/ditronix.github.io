const origin = 'https://ditronix.github.io';
const wrenRepo = 'WREN-Recliner-Linear-Motor-Controller-IoT-Home-Automation';
const wrenRoot = '/' + wrenRepo + '/';
const rename = new Map([
  ['espkite-esp32-c6-sx1262-lora-rs485-60v-relays', 'espkite-esp32-c6-sx1262-lora-rs485-60v-relay'],
]);

function wrenFirmwareDownload(url) {
  const githubPrefix = new RegExp('^/DitroniX/' + wrenRepo + '/(?:raw|blob)/main/');
  const rawPrefix = '/DitroniX/' + wrenRepo + '/main/';
  try {
    const source = url.hostname === 'github.com' && githubPrefix.test(url.pathname)
      ? url.pathname.replace(githubPrefix, '')
      : url.hostname === 'raw.githubusercontent.com' && url.pathname.startsWith(rawPrefix)
        ? url.pathname.slice(rawPrefix.length) : '';
    const parts = source.split('/').map(decodeURIComponent);
    if (!/^Code\/WREN C5 (?:BLE Demo|Home)\/.+\.bin$/i.test(parts.join('/')) ||
        parts.some((part) => !part || part === '.' || part === '..' || /[\/\\]/.test(part))) return null;
    return wrenRoot + 'downloads/' + parts.map(encodeURIComponent).join('/');
  } catch {
    return null;
  }
}

function key(value) {
  try {
    return decodeURIComponent(value).replace(/[<>:"/\\|?*]/g, '').replaceAll(' ', '-').toLowerCase();
  } catch {
    return value.toLowerCase();
  }
}

export async function addWrenRoutes(routes) {
  try {
    const response = await fetch(origin + wrenRoot + 'sitemap.xml', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const pages = new Map();
    const paths = [];
    for (const [, href] of (await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const url = URL.parse(href.replaceAll('&amp;', '&'));
      if (url?.origin !== origin || !url.pathname.startsWith(wrenRoot)) continue;
      paths.push(url.pathname);
      const page = url.pathname.slice(wrenRoot.length).replace(/\.html$/i, '');
      if (/^[^/]+$/.test(page) && page !== 'sitemap' && !/\.pdf$/i.test(page)) {
        pages.set(key(page), wrenRoot + page);
      }
    }
    if (pages.has('documentation')) {
      pages.set('home', pages.get('documentation'));
      routes.set(wrenRepo.toLowerCase(), pages);
    }
    return paths;
  } catch (error) {
    console.warn('WREN links will keep their Wiki fallback: ' + error.message);
    return [];
  }
}

export function wikiRoutes(projects) {
  return new Map(projects.map(({ repo, route, pages }) => [
    repo.toLowerCase(),
    new Map([...pages].map(([name, href]) => [key(name), name === 'Home' ? route : route + href])),
  ]));
}

export function layoutDocumentationTables(html) {
  let longestExampleLabel = 0;
  const content = html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (table) => {
    const firstHeader = table.match(/<th\b[^>]*>([\s\S]*?)<\/th>/i)?.[1].replace(/<[^>]*>/g, '').trim();
    const example = /^Example or folder$/i.test(firstHeader ?? '');
    const labels = [...table.matchAll(/<tr\b[^>]*>\s*<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
    const lengths = labels.map(([, cell]) => cell.replace(/<[^>]*>/g, '').trim().length);
    if (example) longestExampleLabel = Math.max(longestExampleLabel, ...lengths);
    const shortLabels = lengths.length && lengths.every((length) => length <= 64);
    const layout = example ? ' wiki-example-table' : shortLabels ? ' wiki-label-table' : '';
    return '<div class="wiki-table-scroll' + layout + '" tabindex="0">' + table + '</div>';
  });
  if (longestExampleLabel <= 48) return content;
  const width = Math.ceil(longestExampleLabel * 0.6);
  return content.replaceAll('class="wiki-table-scroll wiki-example-table"',
    'class="wiki-table-scroll wiki-example-table" style="--wiki-label-min:' + width + 'rem"');
}

export function rewriteDocumentationLinks(html, routes, codePages = new Map(), codeFiles = new Map()) {
  let count = 0;
  const result = html.replace(/<a\b[^>]*>([\s\S]*?)<\/a>/gi, (link, label) => {
    if (/^(?:Wiki source|GitHub Wiki|Edit on GitHub|View on GitHub|README on GitHub)$/i.test(label.trim())) return link;
    const href = link.match(/^<a\b[^>]*?\bhref=(?:"([^"]+)"|'([^']+)')/i);
    if (!href) return link;
    const address = URL.parse((href[1] ?? href[2]).replaceAll('&amp;', '&'), origin);
    if (!address) return link;
    const firmwareDownload = wrenFirmwareDownload(address);
    if (firmwareDownload) {
      count++;
      return link.replace(/^(<a\b[^>]*?)>/i, (_, tag) => tag
        .replace(/\bhref=(?:"[^"]*"|'[^']*')/i, 'href="' + firmwareDownload + '"')
        .replace(/\s+(?:target|rel)=(?:"[^"]*"|'[^']*')/gi, '') + ' download>');
    }
    let target;
    if (/^(?:www\.)?ditronix\.net$/i.test(address.hostname)) {
      if (/^\/pages\/github\/?$/i.test(address.pathname)) target = '/repositories';
      if (/^\/pages\/github-documentation\/?$/i.test(address.pathname)) target = '/';
    } else if (address.hostname === 'github.com') {
      if (/^\/DitroniX\/Home-Assistant-Dev\/?$/i.test(address.pathname) &&
          /<img\b[^>]*(?:esphome|home(?:%20|[ -])assistant)/i.test(label)) {
        target = routes.get('home-assistant-dev')?.get('home');
      }
      const folder = address.pathname.match(/^\/DitroniX\/([^/]+)\/tree\/(?:main|master)\/(.+?)\/?$/i);
      if (folder && !/\b(?:github|source repository)\b/i.test(label)) {
        try {
          const repo = folder[1].toLowerCase();
          const route = '/code/' + (rename.get(repo) ?? repo) + '/' + decodeURIComponent(folder[2]).toLowerCase() + '/';
          target = codePages.get(route);
        } catch {
          // Leave malformed source URLs alone.
        }
      }
      const file = address.pathname.match(/^\/DitroniX\/([^/]+)\/blob\/(.+)$/i);
      if (file && !address.searchParams.has('raw') && !address.hash && !/\bgithub\b/i.test(label)) {
        try {
          const name = rename.get(file[1].toLowerCase()) ?? file[1].toLowerCase();
          target = codeFiles.get(name + '/' + decodeURIComponent(file[2]));
        } catch {
          // Keep malformed file URLs on GitHub.
        }
      }
      const wiki = address.pathname.match(/^\/DitroniX\/([^/]+)\/wiki(?:\/([^/]+))?\/?$/i);
      if (wiki && !wiki[2]?.startsWith('_')) {
        const repo = wiki[1].toLowerCase();
        const name = key(wiki[2] ?? 'Home');
        target = routes.get(rename.get(repo) ?? repo)?.get(name);
        if (repo === 'ditronix' && name === 'home') target = '/';
      }
    }
    if (!target) return link;
    const destination = (target + address.search + address.hash).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    count++;
    return link.replace(/^(<a\b[^>]*?)>/i, (_, tag) => tag
      .replace(/\bhref=(?:"[^"]*"|'[^']*')/i, () => 'href="' + destination + '"')
      .replace(/\s+(?:target|rel)=(?:"[^"]*"|'[^']*')/gi, '') + '>');
  });
  return { html: result, count };
}

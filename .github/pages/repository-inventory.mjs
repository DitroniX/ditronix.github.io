import { readFile } from 'node:fs/promises';

const shopDirectory = 'https://ditronix.net/pages/github';
const publishedMirror = 'https://ditronix.github.io/repositories.html';
const cardsPattern = /<section class="ditronix-doc-project">[\s\S]*?<\/section>/g;
const indexPattern = /<script type="application\/json" class="ditronix-doc-code-index">\s*([\s\S]*?)\s*<\/script>/;

export function extractDirectory(html) {
  const cards = [...html.matchAll(cardsPattern)].map(([card]) => card);
  const index = html.match(indexPattern);
  const names = new Set(cards.map((card) => card.match(/href="https:\/\/github\.com\/DitroniX\/([\w.-]+)"/)?.[1]));
  if (!index || names.has(undefined) || names.size !== cards.length || cards.length < 30) {
    throw new Error('Directory cards or code folders are missing');
  }
  const groups = JSON.parse(index[1]);
  if (!Array.isArray(groups) || !groups.length || groups.some((group) =>
    !names.has(group.repo) || typeof group.branch !== 'string' || !Array.isArray(group.paths) ||
    group.paths.some((folder) => typeof folder !== 'string'))) {
    throw new Error('Code folders do not match the repository cards');
  }
  const clean = cards.map((card) => {
    // Only mirror the simple markup emitted by the directory inventory generator.
    if (/<(?:script|iframe|object|embed|form|base|meta|style)\b|\s+on[a-z]+\s*=|href\s*=\s*["']\s*(?:javascript|data|vbscript):/i.test(card)) {
      throw new Error('Unexpected markup in a repository card');
    }
    return card;
  });
  const code = JSON.stringify(groups).replaceAll('<', '\\u003c');
  return { html: clean.join('\n') + '\n<script type="application/json" class="ditronix-doc-code-index">\n' + code + '\n</script>', count: cards.length };
}

export async function repositoryInventory(live) {
  const seed = extractDirectory(await readFile('.github/pages/repository-directory.html', 'utf8'));
  if (!live) return seed.html;
  for (const source of [shopDirectory, publishedMirror]) {
    try {
      const response = await fetch(source, { signal: AbortSignal.timeout(15000) });
      if (!response.ok || response.redirected) throw new Error('HTTP ' + response.status + (response.redirected ? ' after redirect' : ''));
      const inventory = extractDirectory(await response.text());
      console.log('Mirrored ' + inventory.count + ' repository cards from ' + source);
      return inventory.html;
    } catch (error) {
      console.warn('Repository inventory unavailable at ' + source + ': ' + error.message);
    }
  }
  console.warn('Using the reviewed repository inventory snapshot.');
  return seed.html;
}

import { readFile } from 'node:fs/promises';
import { scanDirectory } from './scan-repository-directory.mjs';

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
    return card
      .replace(/<a href="\/[^"]+" data-(?:readme|example)-source="(https:\/\/github\.com\/DitroniX\/[\w.-]+\/blob\/[^"<>\s]+)"/g,
        '<a href="$1" target="_blank" rel="noopener noreferrer"')
      .replace(/<a href="\/[^"]+" data-code-source="(https:\/\/github\.com\/DitroniX\/[\w.-]+\/tree\/[^"<>\s]+)"([^>]*)>Code Docs<\/a>/g,
        '<a href="$1" target="_blank" rel="noopener noreferrer"$2>Code</a>')
      .replace(/ data-github-repository(?=>)/g, '')
      .replace(/ data-readme-text="[^"]*"/g, '');
  });
  const code = JSON.stringify(groups).replaceAll('<', '\\u003c');
  return { html: clean.join('\n') + '\n<script type="application/json" class="ditronix-doc-code-index">\n' + code + '\n</script>', count: cards.length, groups };
}

export async function repositoryInventory(live) {
  const seed = extractDirectory(await readFile('.github/pages/repository-directory.html', 'utf8'));
  if (!live) return seed.html;
  let previous = seed;
  try {
    const response = await fetch(publishedMirror, { signal: AbortSignal.timeout(15000) });
    if (!response.ok || response.redirected) throw new Error('HTTP ' + response.status);
    previous = extractDirectory(await response.text());
  } catch (error) {
    console.warn('Could not load the previous directory: ' + error.message);
  }
  try {
    const inventory = await scanDirectory(previous.html);
    const verified = extractDirectory(inventory.html);
    console.log('Scanned GitHub directly: ' + verified.count + ' repositories, ' + inventory.wikiPages
      + ' Wiki pages and ' + inventory.codeFolders + ' code folders.');
    return verified.html;
  } catch (error) {
    if (process.env.GITHUB_ACTIONS === 'true') {
      console.warn('::warning title=Code inventory not refreshed::The build used the last verified inventory. New files will appear after the next successful scan.');
    }
    console.warn('GitHub inventory refresh failed. Keeping the last verified inventory: ' + error.message);
    return previous.html;
  }
}

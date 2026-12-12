export function countPublishedDocumentation(sitemaps) {
  const paths = new Set(sitemaps.flatMap((sitemap) =>
    [...sitemap.querySelectorAll('loc')].map((entry) => new URL(entry.textContent.trim()).pathname)));
  let brochures = 0;
  let documentationPages = 0;
  for (const pathname of paths) {
    if (/\.pdf$/i.test(pathname)) brochures++;
    else if (pathname !== '/' && pathname !== '/repositories.html' && !pathname.endsWith('/sitemap.html')) documentationPages++;
  }
  return { brochures, documentationPages };
}

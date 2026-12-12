const recognisedTerms = new Set([
  'arduino', 'bluetooth', 'calibration', 'certification', 'ct', 'ct clamp', 'datasheet',
  'dmx', 'epem', 'esphome', 'esp32', 'firmware', 'flex', 'flix', 'home assistant',
  'ibem', 'ipem', 'ipem plus', 'ipem six', 'platformio', 'rogowski', 'rs485',
  'schematic', 'wiring', 'wren', 'wren c5',
]);
const aliases = new Map([
  ['c5', 'wren c5'], ['ct clamps', 'ct clamp'], ['datasheets', 'datasheet'],
  ['ipem s3', 'ipem s3-ai'], ['ipem s3 ai', 'ipem s3-ai'], ['ipem s3ai', 'ipem s3-ai'],
  ['platform io', 'platformio'], ['rs 485', 'rs485'],
]);

function searchTerm(query) {
  const key = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return aliases.get(key) ?? (recognisedTerms.has(key) ? key : '(other)');
}

export function createSearchAnalytics(area, resultContainer) {
  let query = '';
  let reportedQuery;
  let detail;
  let timer;

  function emit(event, parameters) {
    window.dispatchEvent(new CustomEvent('ditronix-search-analytics', {
      detail: { event, parameters },
    }));
  }

  function report() {
    clearTimeout(timer);
    if (!detail) return;
    const event = detail;
    detail = undefined;
    reportedQuery = query;
    emit('view_search_results', event);
  }

  function trackClick(event) {
    const link = event.target.closest?.('a[href]');
    if (!query || !link || !resultContainer.contains(link) ||
        (event.type === 'auxclick' && event.button !== 1)) return;
    const destination = new URL(link.href, location.href);
    if (!['http:', 'https:'].includes(destination.protocol)) return;
    report();
    emit('search_result_click', {
      search_area: area,
      search_term: searchTerm(query),
      result_url: destination.origin + destination.pathname,
    });
  }

  resultContainer.addEventListener('click', trackClick, true);
  resultContainer.addEventListener('auxclick', trackClick, true);

  return {
    update(nextQuery, count) {
      if (nextQuery !== query) reportedQuery = undefined;
      if (nextQuery === reportedQuery) return;
      clearTimeout(timer);
      query = nextQuery;
      detail = query && Number.isInteger(count)
        ? { search_area: area, search_term: searchTerm(query), result_count: count }
        : undefined;
      if (detail) timer = setTimeout(report, 900);
    },
  };
}

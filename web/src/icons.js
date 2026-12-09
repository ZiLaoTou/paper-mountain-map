const paths = {
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 2 M12 17h.01',
  chart: 'M4 3v17h17 M8 15v-4 M13 15V5 M18 15V8',
  spark: 'M10 3Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 3Z M19 2v6 M16 5h6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  peak: 'M2 19 10 4l5 9 3-5 5 11H2Z M7 10l3 2 3-2',
  pass: 'M12 2 22 12 12 22 2 12Z M9 12h6',
  arrow: 'M3 18l7-8 4 4 7-10 M14 4h7v7',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  reset: 'M3 11a9 9 0 1 1 2 7 M3 4v7h7',
  list: 'M3 5h18 M3 12h18 M3 19h18',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

document.querySelectorAll('[data-icon]').forEach(el => {
  el.outerHTML = icon(el.dataset.icon);
});

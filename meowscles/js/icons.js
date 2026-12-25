const P = {
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  chart: '<path d="M5 20v-6M12 20V4M19 20v-9"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  rest: '<path d="M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM7 2v2M11 2v2"/>',
  skip: '<path d="M6 12h12"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="m3 17 6-6 4 4 8-8M15 7h6v6"/>',
  down: '<path d="m3 7 6 6 4-4 8 8M15 17h6v-6"/>',
  steady: '<path d="M4 12h15M15 8l4 4-4 4"/>',
  missing: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  mood: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.2 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 9.5h.01M15 9.5h.01"/>',
  day: '<rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
};
export const icon = (name, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
export const crown = '<svg class="crown" viewBox="0 0 48 34" aria-hidden="true"><path d="M5 29 3 8l11 9L24 3l10 14 11-9-2 21z" fill="#FF6FAE" stroke="#0B0B0D" stroke-width="3" stroke-linejoin="round"/></svg>';

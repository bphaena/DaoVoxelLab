/** Inline SVG glyphs (24x24, stroke = currentColor) so the HUD never depends on icon fonts. */

const svg = (body: string, extra = ''): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const ICON_SWORD = svg(
  '<path d="M20 4l-3.4.7-9 9 2.7 2.7 9-9z"/><path d="M5.4 12.4l6.2 6.2"/><path d="M7.4 16.6L4 20"/>',
);

export const ICON_HOOK = svg(
  '<circle cx="18.6" cy="5.4" r="1.7"/><path d="M17.3 6.7L11 13"/><path d="M11 13c-3.6.9-6-1-6.2-4.4"/><path d="M11 13c-.9 3.6 1 6 4.4 6.2"/><path d="M11 13l-4.6 4.6"/>',
);

export const ICON_FLY = svg(
  '<path d="M8 8.4l10.2-.7L22 9.6l-3.8 1.9L8 10.8z"/><path d="M8 6.6v6"/><path d="M4 9.6h4"/><path d="M3 15.2h10"/><path d="M7 18.6h9"/>',
);

export const ICON_ROCKET = svg(
  '<g transform="rotate(45 12 12)"><path d="M12 2.6c2.8 2.4 3.8 5.6 3.8 8.6v3.6H8.200v-3.6c0-3 1-6.2 3.8-8.600z"/><circle cx="12" cy="9" r="1.4"/><path d="M8.2 12.4l-2.800 3.800h2.800"/><path d="M15.800 12.400l2.800 3.800h-2.800"/><path d="M10.400 17.600l1.600 3.400 1.600-3.400"/></g>',
);

export const ICON_HAMMER = svg(
  '<path d="M13.400 3.400l7.200 7.200-3.200 3.200-7.200-7.200z"/><path d="M12 10l-8.200 8.200a1.550 1.550 0 0 0 2.200 2.200l8.200-8.200"/>',
);

export const ICON_SUN = svg(
  '<circle cx="12" cy="12" r="3.800"/><path d="M12 2.800v2.400M12 18.800v2.400M2.800 12h2.400M18.800 12h2.400M5.500 5.500l1.700 1.700M16.800 16.800l1.700 1.700M5.500 18.500l1.700-1.700M16.800 7.200l1.700-1.700"/>',
);

export const ICON_MOON = svg('<path d="M20 14.600A8.600 8.600 0 1 1 9.400 4a6.900 6.900 0 0 0 10.600 10.600z"/>');

export const ICON_RESET = svg('<path d="M4.500 12a7.500 7.500 0 1 0 2.300-5.400"/><path d="M4.200 4.600v4.200h4.200"/>', 'stroke-width="2"');

export const ICON_CLOSE = svg('<path d="M6 6l12 12M18 6L6 18"/>', 'stroke-width="2"');

/** Hotbar glyphs, indexed like HOTBAR_SLOTS. */
export const SLOT_ICONS: readonly string[] = [ICON_SWORD, ICON_HOOK, ICON_FLY, ICON_ROCKET, ICON_HAMMER];

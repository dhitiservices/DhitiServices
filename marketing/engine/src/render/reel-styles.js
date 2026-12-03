// Reel style library. Each style is a named renderer with its own templates; the style of a reel follows its planned
// publish month (config.reelStyleByMonth, approved by the owner month by month). A month without an entry uses the
// default style. New monthly styles are added here next to the existing ones.
//
//   classic  src/render/video.js  templates/reel.css, reel-runtime.js   footage-led reel (default)
//   film     src/render/film.js   templates/film/                       launch-film look (December 2026)
import { config } from '../config.js';
import { FILM_TYPES } from './film-scenes.js';

export const DEFAULT_REEL_STYLE = 'classic';

export const REEL_STYLES = Object.freeze({
  classic: {
    templates: ['reel.css', 'reel-runtime.js'],
    /** Classic specs: scenes with on_screen_text + clip/photo (no film scene types). */
    accepts: (body) => Array.isArray(body?.scenes) && body.scenes.length > 0 && !body.scenes.some((s) => FILM_TYPES.includes(s?.type)),
    render: async (body, opts) => (await import('./video.js')).renderVideo(body, opts),
  },
  film: {
    templates: ['film/film.css', 'film/film-runtime.js'],
    /** Film specs: every scene has a film scene type. */
    accepts: (body) => Array.isArray(body?.scenes) && body.scenes.length > 0 && body.scenes.every((s) => FILM_TYPES.includes(s?.type)),
    render: async (body, opts) => (await import('./film.js')).renderFilm(body, opts),
    stills: async (body, times, opts) => (await import('./film.js')).renderFilmStills(body, times, opts),
  },
});

/** "2026-12" from a date or date-time string (null when it has none). */
export function monthOf(date) {
  const m = /^(\d{4})-(\d{2})/.exec(String(date ?? '').trim());
  return m ? `${m[1]}-${m[2]}` : null;
}

/**
 * The style a reel renders in, with the reason:
 *   1. body.style when it names a known style (a saved reel keeps its look when it is re-rendered later, e.g. with
 *      the owner's voiceover in the next month);
 *   2. else the style of the planned publish month (config.reelStyleByMonth or byMonth);
 *   3. else the default style.
 * A style whose spec shape does not fit the body (a classic spec in a film month) falls back to the default.
 * Returns { style, source: 'spec'|'month'|'default', month, warning? }.
 */
export function resolveReelStyle(body, { publishDate = null, byMonth = config.reelStyleByMonth } = {}) {
  const month = monthOf(publishDate);
  const named = typeof body?.style === 'string' ? body.style.trim() : '';
  if (named && !REEL_STYLES[named]) return { style: DEFAULT_REEL_STYLE, source: 'default', month, warning: `unknown reel style "${named}"; using ${DEFAULT_REEL_STYLE}` };
  const monthStyle = month && byMonth?.[month] && REEL_STYLES[byMonth[month]] ? byMonth[month] : DEFAULT_REEL_STYLE;
  const pick = named ? { style: named, source: 'spec' } : { style: monthStyle, source: monthStyle === DEFAULT_REEL_STYLE ? 'default' : 'month' };
  if (!REEL_STYLES[pick.style].accepts(body)) {
    if (!REEL_STYLES[DEFAULT_REEL_STYLE].accepts(body)) throw new Error(`the reel spec has the shape of neither the "${pick.style}" style nor the default style; write it for ${monthStyle} (the style of ${month || 'its month'})`);
    return { style: DEFAULT_REEL_STYLE, source: 'default', month, warning: `the spec does not have the shape of the "${pick.style}" style (${pick.source}); using ${DEFAULT_REEL_STYLE}` };
  }
  const warning = named && month && named !== monthStyle ? `the spec names style "${named}" but ${month} is "${monthStyle}"; kept "${named}" (a saved reel keeps its look on re-render)` : undefined;
  return { ...pick, month, ...(warning ? { warning } : {}) };
}

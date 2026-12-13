/** Live values the server sends with a screen's list; the screen fills them into an approved live line. */
export type LiveValues = { temperature: number | null; time: string | null; iftarMinutes: number | null; score: string | null };

const TOKEN = /\{([a-z_]+)(?::([0-9T:-]{10,16}))?\}/g;

function plural(n: number, word: string) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

/**
 * Fills an approved template. Returns null when any value is missing or a
 * countdown has passed, so the screen shows the plain ad rather than a broken line.
 */
export function fillLiveLine(template: string, live: LiveValues | undefined, now = Date.now()): string | null {
  let missing = false;
  const text = template.replace(TOKEN, (_whole, name: string, target?: string) => {
    if (name === 'temperature') { if (live?.temperature == null) missing = true; return `${live?.temperature ?? ''}°C`; }
    if (name === 'time') {
      const time = live?.time ?? new Date(now + 4 * 3_600_000).toISOString().slice(11, 16);
      return time;
    }
    if (name === 'iftar') {
      if (live?.iftarMinutes == null) { missing = true; return ''; }
      const m = live.iftarMinutes;
      return m >= 60 ? `${plural(Math.floor(m / 60), 'hour')} ${plural(m % 60, 'minute')}` : plural(m, 'minute');
    }
    if (name === 'score') { if (!live?.score) missing = true; return live?.score ?? ''; }
    if (name === 'countdown' && target) {
      const left = Date.parse(`${target}+04:00`) - now;
      if (!(left > 0)) { missing = true; return ''; }
      const minutes = Math.floor(left / 60_000);
      const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), mins = minutes % 60;
      return days ? `${plural(days, 'day')} ${plural(hours, 'hour')}` : hours ? `${plural(hours, 'hour')} ${plural(mins, 'minute')}` : plural(Math.max(1, mins), 'minute');
    }
    if (name === 'days_to' && target) {
      const today = Date.parse(new Date(now + 4 * 3_600_000).toISOString().slice(0, 10));
      const days = Math.round((Date.parse(target.slice(0, 10)) - today) / 86_400_000);
      if (days < 0) { missing = true; return ''; }
      return days === 0 ? 'today' : plural(days, 'day');
    }
    missing = true;
    return '';
  });
  return missing ? null : text;
}

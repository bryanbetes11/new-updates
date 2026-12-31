import { format, parseISO } from 'date-fns';
import type { Event } from '../types';
import { formatTime12Hour } from './timeFormat';

type SearchEvent = Pick<Event, 'event_type' | 'title' | 'event_date' | 'start_time'>;

// Match visible schedule information only. Names in the roster, absence notes
// and internal descriptions are deliberately outside event search.
export function scheduleSearch(search: string) {
  const query = search.trim().toLowerCase();
  const words = query.split(/[\s,]+/).filter(Boolean);
  return (event: SearchEvent, role = '') => {
    if (!words.length) return true;
    const title = [event.title, event.event_type, role].join(' ').toLowerCase();
    if (title.includes(query)) return true;
    const date = parseISO(event.event_date);
    if (Number.isNaN(date.getTime())) return false;
    const time = formatTime12Hour(event.start_time).toLowerCase();
    const dateText = format(date, 'EEEE MMMM d yyyy').toLowerCase();
    return words.every(word => {
      // Keep searches such as Jan 1 distinct from Jan 10.
      if (/^\d{1,2}$/.test(word)) return date.getDate() === Number(word);
      const shortDate = /^(\d{1,2})\/(\d{1,2})$/.exec(word);
      if (shortDate) return Number(shortDate[1]) === date.getMonth() + 1 && Number(shortDate[2]) === date.getDate();
      return title.includes(word) || dateText.includes(word) || event.event_date.includes(word) ||
        time.includes(word) || time.replace(' ', '').includes(word);
    });
  };
}

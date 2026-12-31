import { escapeText, foldLine, utc } from './calendarText';

export const churchAddress = 'Q3C6+67C, Sampaguita, Barrio Concepcion, Caloocan, Metro Manila';
export const directions = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(churchAddress);

// The visitor API never returns internal event titles, IDs, or team details.
export interface WorshipDate {
  label: string;
  day: string;
  start: string;
  end: string | null;
}

export interface WorshipService extends WorshipDate {
  id: string;
}

export interface WorshipChoice extends WorshipDate {
  event_id: string;
  public_id: string | null;
}

export type WorshipChange = WorshipChoice & { visible: boolean };

export function scheduleChanges(options: WorshipChoice[], selected: Set<string>): WorshipChange[] {
  return options.filter(row => Boolean(row.public_id) !== selected.has(row.event_id))
    .map(row => ({ ...row, visible: selected.has(row.event_id) }));
}

export type DateFilter = 'all' | 'selected' | 'hidden';

export function filterChoices(options: WorshipChoice[], selected: Set<string>, kind: string, filter: DateFilter) {
  return options.filter(row => (!kind || row.label === kind) &&
    (filter === 'all' || selected.has(row.event_id) === (filter === 'selected')));
}

// Preserve the original row for optimistic updates. A cached, older response
// may still contain the team's call time, which never belongs on a visitor pass.
function publicStart(service: WorshipDate) {
  return service.label === 'Sunday worship' ? '09:00' : service.start;
}

function publicEnd(service: WorshipDate) {
  return service.end && service.end > publicStart(service) && service.end > service.start ? service.end : null;
}

function serviceTime(service: WorshipDate, field: 'start' | 'end') {
  const time = field === 'end' ? publicEnd(service) ?? publicStart(service) : publicStart(service);
  return new Date(service.day + 'T' + time + ':00+08:00');
}

export function upcomingServices(services: WorshipService[], now: Date) {
  return services.filter(service => serviceTime(service, 'end') > now);
}

const localDay = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', month: 'long', day: 'numeric', weekday: 'long',
});
const localTime = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true,
});

export function serviceDetails(service: WorshipDate) {
  const start = serviceTime(service, 'start');
  return { date: localDay.format(start), time: localTime.format(start), iso: start.toISOString(), start: publicStart(service) };
}

export function serviceCalendar(service: WorshipService, generated: Date) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MCJC Church//Worship//EN',
    'BEGIN:VEVENT',
    'UID:worship-' + encodeURIComponent(service.id) + '@mcjcchurch.com',
    'DTSTAMP:' + utc(generated.getTime()),
    'DTSTART:' + utc(serviceTime(service, 'start').getTime()),
    ...(publicEnd(service) ? ['DTEND:' + utc(serviceTime(service, 'end').getTime())] : []),
    'SUMMARY:' + escapeText(service.label) + ' at MCJC Church',
    'LOCATION:' + escapeText('MCJC Church, ' + churchAddress),
    'URL:' + directions,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(foldLine).join('\r\n');
}

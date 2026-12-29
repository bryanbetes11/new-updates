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

function serviceTime(service: WorshipDate, field: 'start' | 'end') {
  return new Date(service.day + 'T' + (service[field] || service.start) + ':00+08:00');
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
  return { date: localDay.format(start), time: localTime.format(start), iso: start.toISOString() };
}

export function serviceCalendar(service: WorshipService, generated: Date) {
  const utc = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MCJC Church//Worship//EN',
    'BEGIN:VEVENT',
    'UID:worship-' + service.id + '@mcjcchurch.com',
    'DTSTAMP:' + utc(generated),
    'DTSTART:' + utc(serviceTime(service, 'start')),
    ...(service.end ? ['DTEND:' + utc(serviceTime(service, 'end'))] : []),
    'SUMMARY:' + service.label + ' at MCJC Church',
    'LOCATION:MCJC Church',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

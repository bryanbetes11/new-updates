import { filterChoices, scheduleChanges, serviceCalendar, serviceDetails, upcomingServices, type WorshipChoice, type WorshipService } from '../src/lib/worshipServices';
import { isRememberableAppRoute } from '../src/lib/appStartup';

function check(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

const before = new Date('2026-12-30T03:00:00+08:00');
const dates = { day: '2027-01-03', start: '07:30', end: '11:30', label: 'Sunday worship' };
const first: WorshipService = { ...dates, id: 'listing-1' };
const later: WorshipService = { ...dates, id: 'listing-2', day: '2027-01-10' };
const services = [first, later];
check(upcomingServices([], before).length === 0, 'nothing is listed without public selections');
check(serviceDetails(first).date === 'Sunday, January 3', 'Manila Sunday date');
check(serviceDetails(first).time.replace(/\s/g, ' ') === '9:00 AM', 'visitor time stays separate from an early team call');
check(upcomingServices(services, new Date('2027-01-03T11:29:00+08:00'))[0] === first, 'keeps current service');
check(upcomingServices(services, new Date('2027-01-03T11:30:00+08:00'))[0] === later, 'past services disappear');
check(upcomingServices(services, new Date('2027-02-28T11:31:00+08:00')).length === 0, 'does not invent later dates');
const calendar = serviceCalendar(first, before);
check(calendar.includes('DTSTART:20270103T010000Z\r\nDTEND:20270103T033000Z\r\n'), 'Sunday visitors arrive for 9 AM Manila time');
check(calendar.includes('SUMMARY:Sunday worship at MCJC Church\r\n'), 'uses public-facing label');
check(calendar.endsWith('END:VCALENDAR\r\n'), 'calendar closes correctly');
const prayer = { ...first, label: 'Prayer meeting', start: '18:30', end: null, id: 'listing-3' };
check(calendar.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75), 'calendar wraps long lines');
const unfolded = calendar.replace(/\r\n /g, '');
check(unfolded.includes('Q3C6+67C\\, Sampaguita\\, Barrio Concepcion\\, Caloocan\\, Metro Manila') && unfolded.includes('Q3C6%2B67C'), 'directions and full address in calendar');
check(!serviceCalendar({ ...first, end: '08:30' }, before).includes('DTEND'), 'never export an end before worship begins');
check(upcomingServices([{ ...first, end: null }], new Date('2027-01-03T08:59:00+08:00')).length === 1, 'a service with no end time remains visible until worship');
check(serviceCalendar({ ...first, label: 'Other,\ntitle; 🏠'.repeat(10) }, before).split('\r\n').every(line => new TextEncoder().encode(line).length <= 75) && !serviceCalendar({ ...first, label: 'Other\nATTENDEE:value' }, before).includes('\nATTENDEE:'), 'folds UTF-8 and escapes untrusted text');
const second = serviceCalendar(prayer, before);
check(second.includes('DTSTART:20270103T103000Z') && serviceDetails(prayer).start === '18:30', 'non-Sunday events retain their own service time');
check(second.includes('SUMMARY:Prayer meeting at MCJC Church') && !second.includes('DTEND'), 'other public events without end times');
check(second.includes('UID:worship-listing-3@') && calendar.includes('UID:worship-listing-1@'), 'same-day events have distinct calendar IDs');
check(serviceCalendar({ ...first, day: '2027-01-24' }, before).includes('UID:worship-listing-1@'), 'rescheduling preserves identity');
const choices: WorshipChoice[] = [
  { ...dates, event_id: 'internal-a', public_id: first.id },
  { ...dates, event_id: 'internal-b', public_id: null },
  { ...dates, event_id: 'internal-c', public_id: null },
];
const filtered = [...choices, { ...choices[0], event_id: 'another', label: 'Prayer meeting' }];
const chosen = new Set(['internal-b', 'another']);
check(filterChoices(filtered, chosen, 'Sunday worship', 'selected').map(r => r.event_id).join() === 'internal-b', 'selection filter respects the current preview');
check(filterChoices(filtered, chosen, '', 'hidden').length === 2, 'unchecked dates across gatherings');
check(filterChoices(filtered, chosen, 'Prayer meeting', 'all').length === 1 && scheduleChanges(filtered, chosen).length === 2, 'review still includes changes outside the filter');
const changes = scheduleChanges(choices, new Set(['internal-b']));
check(changes.length === 2 && !changes[0].visible && changes[1].visible, 'only the two changed selections are saved');
check(changes[0].public_id === first.id && changes[1].start === dates.start, 'preserves the reviewed version for conflict handling');
check(!isRememberableAppRoute('/') && !isRememberableAppRoute('/landing'), 'public page does not replace a member workspace');

import { scheduleChanges, serviceCalendar, serviceDetails, upcomingServices, type WorshipChoice, type WorshipService } from '../src/lib/worshipServices';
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
check(serviceDetails(first).date === 'Sunday, January 3', 'Manila date even if Saturday in UTC');
check(serviceDetails(first).time.replace(/\s/g, ' ') === '7:30 AM', 'Manila time');
check(upcomingServices(services, new Date('2027-01-03T11:29:00+08:00'))[0] === first, 'keeps current service');
check(upcomingServices(services, new Date('2027-01-03T11:30:00+08:00'))[0] === later, 'past services disappear');
check(upcomingServices(services, new Date('2027-02-28T11:31:00+08:00')).length === 0, 'does not invent later dates');
const calendar = serviceCalendar(first, before);
check(calendar.includes('DTSTART:20270102T233000Z\r\nDTEND:20270103T033000Z\r\n'), 'calendar crosses midnight in UTC');
check(calendar.includes('SUMMARY:Sunday worship at MCJC Church\r\n'), 'uses public-facing label');
check(calendar.endsWith('END:VCALENDAR\r\n'), 'calendar closes correctly');
const prayer = { ...first, label: 'Prayer meeting', start: '18:30', end: null, id: 'listing-3' };
const second = serviceCalendar(prayer, before);
check(second.includes('SUMMARY:Prayer meeting at MCJC Church') && !second.includes('DTEND'), 'other public events without end times');
check(second.includes('UID:worship-listing-3@') && calendar.includes('UID:worship-listing-1@'), 'same-day events have distinct calendar IDs');
check(serviceCalendar({ ...first, day: '2027-01-24' }, before).includes('UID:worship-listing-1@'), 'rescheduling preserves identity');
const choices: WorshipChoice[] = [
  { ...dates, event_id: 'internal-a', public_id: first.id },
  { ...dates, event_id: 'internal-b', public_id: null },
  { ...dates, event_id: 'internal-c', public_id: null },
];
const changes = scheduleChanges(choices, new Set(['internal-b']));
check(changes.length === 2 && !changes[0].visible && changes[1].visible, 'only the two changed selections are saved');
check(changes[0].public_id === first.id && changes[1].start === dates.start, 'preserves the reviewed version for conflict handling');
check(!isRememberableAppRoute('/') && !isRememberableAppRoute('/landing'), 'public page does not replace a member workspace');

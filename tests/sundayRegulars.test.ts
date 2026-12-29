import { isApprovedLeaveOnDate } from '../src/lib/memberAvailability';
import { pendingRegularSlots, quarterStart, quarterLabel, regularCandidates, regularForDate, sundayPreview, upcomingSunday, type SundayRoster } from '../src/lib/sundayRegulars';
import type { PlanningEvent } from '../src/lib/teamPlanning';

function check(value: unknown, reason: string) {
  if (!value) throw new Error(reason);
}

const keys = { id: 'keys', name: 'Keys', sort_order: 1, is_leadership: false };
const drums = { ...keys, name: 'Drums', id: 'drums' };
const roles = [keys, drums];
const today = '2026-12-30';
const now = new Date(today + 'T10:00:00+08:00');
const sunday = (date: string): PlanningEvent => ({
  id: date, event_date: date, title: 'Service', event_type: 'Sunday Service',
  start_time: '07:30', end_time: '11:00', event_assignments: [],
});
const a = sunday('2027-01-03');
const b = sunday('2027-01-10');
const c = sunday('2027-01-17');
const d = sunday('2027-01-24');
const roster: SundayRoster = {
  events: [a,b,c,d], excluded: new Set(['excluded']), leave: [], targets: new Map(),
  members: ['one','two','three','excluded'].map(id => ({ id, first_name: id, last_name: '', ministry_status: 'active' })),
  skills: ['one','two','excluded'].map(user_id => ({ role_id: keys.id, user_id })),
  regulars: [], automatic: [],
};
const preview = (member = 'one') => sundayPreview(roster, roles, keys, member, today, now);
const slot = { id: 'assignment', user_id: 'one', role_id: 'keys', status: 'pending' as const };
const reg = { id: 'r', role_id: 'keys', user_id: 'one' };
check(!upcomingSunday(sunday('2026-12-27'),now), 'Skip past Sundays');
check(!upcomingSunday(sunday('2027-01-02'),now), 'Only an actual Sunday');
check(!upcomingSunday({ ...a, event_type: 'Rehearsals' },now), 'Skip other event types');
check(!upcomingSunday({ ...a, lifecycle_override: 'completed' },now), 'Skip completed');
check(!upcomingSunday(a,new Date('2027-01-03T07:30:00+08:00')), 'Do not invite after the service starts');
check(regularCandidates(roster,keys.id).length === 2, 'Filter missing skills and excluded members');
check(preview().every(p => !p.reason), 'Even consecutive Sundays are eligible');
roster.events.push({ ...a, id:'afternoon',start_time:'15:00' });
check(preview().filter(p => !p.reason).length === 4, 'At most one service per member per day');
roster.events.pop();
a.event_assignments = [{ ...slot, user_id: 'two' }];
b.event_assignments = [{ ...slot, status: 'declined' }];
c.event_assignments = [{ ...slot, role_id: drums.id }];
roster.targets.set(d.id,{ keys:0 });
check(preview().every(p => p.reason), 'Respect explicit staff, declined invitations, other roles, and zero targets');
a.event_assignments = []; b.event_assignments = []; c.event_assignments = []; roster.targets.clear();
roster.leave = [{ user_id: 'one', status: 'approved', leave_type: 'range', start_date:b.event_date, end_date:c.event_date }];
check(preview().map(r => !r.reason).join() === 'true,false,false,true','Approved range affects only covered Sundays');
const rehearsal = { ...sunday('2027-01-02'), event_type: 'Rehearsals', linked_event_id: a.id };
roster.events.push(rehearsal);
const single = { user_id: 'one', status: 'approved', unavailable_date: rehearsal.event_date };
roster.leave = [single];
check(preview()[0].reason === 'Out for rehearsal', 'Leave on linked rehearsal');
check(!isApprovedLeaveOnDate({ ...single, status:'pending' },rehearsal.event_date), 'Use approved leave');
check(!isApprovedLeaveOnDate({ ...single, request_type:'swap' },rehearsal.event_date), 'A swap is not a leave');
const recurring = { ...single, is_recurring:true, unavailable_date:a.event_date, recurrence_type:'biweekly' };
check(isApprovedLeaveOnDate(recurring,c.event_date) && !isApprovedLeaveOnDate(recurring,b.event_date), 'Biweekly absence');
check(isApprovedLeaveOnDate({ ...recurring,recurrence_type:'weekly' },b.event_date), 'Weekly absence');
check(isApprovedLeaveOnDate({ ...recurring,recurrence_type:'monthly' },'2027-02-03'), 'Monthly absence');
roster.leave = [];
roster.regulars = [reg];
roster.automatic = [{ assignment_id:slot.id,event_id:a.id,role_id:keys.id,user_id:'one' }];
a.event_assignments = [slot];
check(preview()[0].reason === 'Already assigned', 'No duplicate when the regular is already scheduled');
check(!preview('two')[0].reason && pendingRegularSlots(roster,reg,now).length === 1, 'Changing the regular replaces automatic pending requests');
a.event_assignments = [{ ...slot, status:'confirmed' }];
check(preview('two')[0].reason && !pendingRegularSlots(roster,reg,now).length, 'Keep confirmed dates');
a.event_assignments = [{ ...slot, id:'hand-picked' }];
check(preview('two')[0].reason && !pendingRegularSlots(roster,reg,now).length, 'Keep manually assigned dates');
roster.regulars = [{ ...reg, role_id:drums.id }];
check(preview().every(p => p.reason), 'A person cannot be a regular for two roles at the same time');

const q1 = '2027-01-01', q2 = '2027-04-01';
check(quarterStart('2026-12-31') === '2026-10-01' && quarterStart('2027-03-31') === q1 &&
  quarterStart('2027-04-01') === q2 && quarterLabel('2027-07-01') === 'Q3 2027', 'Calendar quarters include their last day and have a year');
const april = sunday('2027-04-04');
const july = sunday('2027-07-04');
const custom = { ...reg, id:'q1', user_id:'two', quarter_start:q1, excluded_event_ids:[a.id] };
const quarterly: SundayRoster = {
  ...roster, events:[a,b,c,d,april,july], regulars:[reg,custom],
  automatic:[{assignment_id:slot.id,role_id:keys.id,user_id:'one',event_id:april.id}],
};
april.event_assignments = [slot];
a.event_assignments = [];
check(regularForDate(quarterly,keys.id,a.event_date) === custom &&
  regularForDate(quarterly,keys.id,april.event_date) === reg, 'Quarter wins, including exceptions. Other quarters use the default');
const quarterPreview = (q:string | null, who:string, skips:string[] = []) =>
  sundayPreview(quarterly,roles,keys,who,today,now,q,skips);
const selectedQuarter = quarterPreview(q1,'two',[a.id]);
check(selectedQuarter.length === 4 && selectedQuarter[0].skipped && selectedQuarter[0].adjustable &&
  selectedQuarter.filter(o=>!o.reason).length === 3,'One skip leaves three January Sundays');
check(!quarterPreview(q1,'two')[0].reason, 'Undo makes a skipped date available');
check(quarterPreview(null,'one').length === 2 && quarterPreview(q2,'two').length === 1,
  'An ongoing edit cannot replace a quarter-specific pick');
check(pendingRegularSlots(quarterly,reg,now,q1).length === 0 && pendingRegularSlots(quarterly,reg,now,q2).length === 1,
  'A quarter edit may only undo automatic pending assignments in that quarter');
check(!quarterPreview(q2,'two')[0].reason, 'A pending default can be changed for the quarter');
april.event_assignments = [{...slot,status:'confirmed'}];
check(!quarterPreview(q2,'two')[0].adjustable && !!quarterPreview(q2,'two')[0].reason,'A confirmed assignment remains in place');
april.event_assignments = [{...slot,id:'manual'}];
check(!quarterPreview(q2,'one')[0].adjustable,'Hand-picked assignments cannot be skipped from the quarter editor');
quarterly.skills.push({role_id:drums.id,user_id:'two'});
check(regularCandidates(quarterly,drums.id,q1,today).some(m=>m.otherRole===keys.id) &&
  regularCandidates(quarterly,drums.id,q2,today).some(m=>!m.otherRole),
  'Different roles in different quarters are allowed. Overlapping roles are blocked');
check(quarterPreview('2028-01-01','two').length === 0, 'A future year with no scheduled services has a clean preview');

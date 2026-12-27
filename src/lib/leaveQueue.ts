import { churchToday, type LeaveDates } from './workflowDates';

export const leaveTypesFilter = 'request_type.eq.leave,request_type.is.null';

export function isPastLeave(leave: LeaveDates & { is_recurring?: boolean }, today = churchToday()) {
  const end = leave.leave_type === 'range' ? leave.end_date : leave.unavailable_date;
  return !leave.is_recurring && !!end && end < today;
}

// Match isPastLeave in count-only PostgREST queries. Today and a range's
// last day are still active, even for a reviewer in another time zone.
export function activeLeaveFilter(today = churchToday()) {
  return [
    'is_recurring.eq.true',
    `and(leave_type.eq.range,or(end_date.gte.${today},end_date.is.null))`,
    `and(or(leave_type.eq.single,leave_type.is.null),or(unavailable_date.gte.${today},unavailable_date.is.null))`,
  ].join(',');
}

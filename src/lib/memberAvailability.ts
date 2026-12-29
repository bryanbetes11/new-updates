export interface MemberAvailabilityWindow {
  user_id: string;
  status: string;
  request_type?: string | null;
  leave_type?: string | null;
  unavailable_date?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  is_recurring?: boolean;
  recurrence_type?: string | null;
}

export function parseAvailabilityDate(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

export function isApprovedLeaveOnDate(availability: MemberAvailabilityWindow, eventDate?: string | null) {
  if (!eventDate || availability.status !== 'approved') return false;
  if (availability.request_type && availability.request_type !== 'leave') return false;

  const start = availability.leave_type === 'range' ? availability.start_date : availability.unavailable_date;
  const end = availability.leave_type === 'range' ? availability.end_date : start;
  if (availability.is_recurring && start && end && eventDate >= start && eventDate > end) {
    if (!parseAvailabilityDate(eventDate) || !parseAvailabilityDate(start) || !parseAvailabilityDate(end) || end < start) return false;
    const diff = (date: string) => (Date.parse(date) - Date.parse(start)) / 86400000;
    if (availability.recurrence_type === 'monthly') {
      // Even a start on the 31st has a valid anniversary within the last 62 days.
      const day = Number(start.slice(-2));
      const window = Math.min(61, diff(end));
      const candidate = new Date(eventDate + 'T00:00:00Z');
      for (let i = 0; i <= window; i++) {
        if (candidate.getUTCDate() === day) return true;
        candidate.setUTCDate(candidate.getUTCDate() - 1);
      }
      return false;
    }
    const interval = availability.recurrence_type === 'weekly' ? 7 : availability.recurrence_type === 'biweekly' ? 14 : 0;
    return !!interval && diff(eventDate) % interval <= diff(end);
  }

  if (availability.leave_type === 'range') {
    return Boolean(
      availability.start_date
      && availability.end_date
      && availability.start_date <= eventDate
      && availability.end_date >= eventDate,
    );
  }

  return availability.unavailable_date === eventDate;
}

export function getOutMemberIdsForDate(availability: MemberAvailabilityWindow[], eventDate?: string | null) {
  return new Set(
    availability
      .filter(entry => isApprovedLeaveOnDate(entry, eventDate))
      .map(entry => entry.user_id),
  );
}

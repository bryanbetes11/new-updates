import { useState, useCallback, useEffect } from 'react';
import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval,
  format, isSameMonth, isSameDay, addMonths, subMonths, parseISO, differenceInDays
} from 'date-fns';
import { ChevronLeft, ChevronRight, Cake, CalendarOff, GripVertical } from 'lucide-react';
import { churchToday } from '../lib/workflowDates';
import { formatTime12Hour } from '../lib/timeFormat';
import type { Event } from '../types';
import { describeSetlistReviewAge, isSetlistPendingProcess } from '../lib/setlistReviewAge';

interface CalendarEntry {
  type: 'birthday' | 'leave';
  date: string;
  name: string;
  reason?: string;
  status?: string;
}

interface SetlistInfo {
  status: string;
  created_at: string;
  submitted_at: string | null;
}

interface CalendarGridProps {
  events: Event[];
  searching?: boolean;
  calendarEntries: CalendarEntry[];
  songLeaderMap: Record<string, string>;
  setlistStatusMap?: Record<string, string>;
  setlistInfoMap?: Record<string, SetlistInfo>;
  onEventClick: (eventId: string) => void;
  onCreateEvent?: (date?: string) => void;
  onEventDateChange?: (eventId: string, newDate: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CALENDAR_MONTH_STORAGE_KEY = 'eventsCalendarMonth';

function getInitialCalendarMonth() {
  const storedMonth = localStorage.getItem(CALENDAR_MONTH_STORAGE_KEY);
  if (storedMonth && /^\d{4}-\d{2}$/.test(storedMonth)) {
    const parsedMonth = parseISO(`${storedMonth}-01`);
    if (!Number.isNaN(parsedMonth.getTime())) return parsedMonth;
  }
  return parseISO(churchToday());
}

export function CalendarGrid({ events, searching = false, calendarEntries, songLeaderMap, setlistStatusMap, setlistInfoMap, onEventClick, onCreateEvent, onEventDateChange }: CalendarGridProps) {
  const [currentMonth, setCurrentMonth] = useState(getInitialCalendarMonth);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const calStart = startOfWeek(monthStart);
  const calEnd = endOfWeek(monthEnd);
  const days = eachDayOfInterval({ start: calStart, end: calEnd });
  const calendarToday = parseISO(churchToday());
  const currentKey = format(currentMonth, 'yyyy-MM');
  const monthCounts = new Map<string, number>();
  for (const event of events) {
    const key = event.event_date.slice(0, 7);
    monthCounts.set(key, (monthCounts.get(key) || 0) + 1);
  }
  const monthKeys = [...monthCounts.keys()].sort();
  const currentCount = monthCounts.get(currentKey) || 0;
  const closestMatch = monthKeys.find(key => key > currentKey) ?? monthKeys[monthKeys.length - 1];
  const monthLabel = (value: string) => format(parseISO(value + '-01'), 'MMMM yyyy');

  const getEventsForDay = (day: Date) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    return events.filter(e => e.event_date === dateStr);
  };

  const getEntriesForDay = (day: Date) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    return calendarEntries.filter(e => e.date === dateStr);
  };

  useEffect(() => {
    localStorage.setItem(CALENDAR_MONTH_STORAGE_KEY, format(currentMonth, 'yyyy-MM'));
  }, [currentMonth]);

  const handleDragStart = useCallback((e: React.DragEvent, eventId: string) => {
    e.dataTransfer.setData('text/plain', eventId);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, dateStr: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverDate(dateStr);
  }, []);

  const handleDragLeave = useCallback(() => {
    setDragOverDate(null);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent, dateStr: string) => {
    e.preventDefault();
    setDragOverDate(null);
    const eventId = e.dataTransfer.getData('text/plain');
    if (eventId && onEventDateChange) {
      const ev = events.find(ev => ev.id === eventId);
      if (ev && ev.event_date !== dateStr) {
        onEventDateChange(eventId, dateStr);
      }
    }
  }, [events, onEventDateChange]);

  return (
    <div className="overflow-hidden rounded-[0.9rem] border border-[#d3d4dd] bg-white shadow-none dark:border-white/[0.08] dark:bg-[#121212] dark:shadow-[0_24px_72px_-60px_rgba(0,0,0,0.95)]">
      <div className="flex items-center justify-between border-b border-[#d3d4dd] px-5 py-4 dark:border-white/[0.08]">
        <button type="button"
          onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
          className="grid size-11 shrink-0 place-items-center rounded-full text-[#62657b] transition-colors hover:bg-[#e6e7ef] hover:text-[#474a65] dark:text-white/[0.58] dark:hover:bg-white/[0.08] dark:hover:text-white"
          aria-label="Previous month"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-center">
          <h2 className="text-[21px] font-extrabold leading-snug text-[#33384b] dark:text-white" aria-live="polite">
            {format(currentMonth, 'MMMM yyyy')}
          </h2>
          <p className="mt-1 text-xs font-medium text-[#575b71] dark:text-white/75" role="status">
            {searching
              ? currentCount + ' this month · ' + events.length + (events.length === 1 ? ' match' : ' matches') + ' overall'
              : currentCount + (currentCount === 1 ? ' event' : ' events')} · Manila time
          </p>
        </div>
        <button type="button"
          onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
          className="grid size-11 shrink-0 place-items-center rounded-full text-[#62657b] transition-colors hover:bg-[#e6e7ef] hover:text-[#474a65] dark:text-white/[0.58] dark:hover:bg-white/[0.08] dark:hover:text-white"
          aria-label="Next month"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-[#d3d4dd] px-4 py-2 text-xs font-semibold text-[#474a65] dark:border-white/10 dark:text-white/80">
        <button type="button" className="min-h-11 rounded-lg border border-[#d3d4dd] px-4 font-bold dark:border-white/20"
          onClick={() => setCurrentMonth(calendarToday)}>Today</button>
        {monthKeys.length > 0 && <select aria-label="Jump to a month with events"
          className="min-h-11 max-w-full rounded-lg border border-[#d3d4dd] bg-white px-3 text-[13px] font-semibold dark:border-white/20 dark:bg-[#191919]"
          value={currentCount ? currentKey : ''} onChange={e => setCurrentMonth(parseISO(e.target.value + '-01'))}>
          <option value="" disabled>{searching ? 'Months with results' : 'Months with events'}</option>
          {monthKeys.map(key => <option key={key} value={key}>{monthLabel(key)} ({monthCounts.get(key)})</option>)}
        </select>}
        {searching && !currentCount && closestMatch && <button type="button"
          onClick={() => setCurrentMonth(parseISO(closestMatch + '-01'))}
          className="inline-flex min-h-11 items-center gap-1 px-2 font-bold text-emerald-800 dark:text-emerald-300">
          Show {monthLabel(closestMatch)} <ChevronRight size={14} aria-hidden="true" />
        </button>}
        {onEventDateChange && <span className="ml-auto text-[#575b71] dark:text-white/70">Drag an event to reschedule it</span>}
      </div>

      <div className="grid grid-cols-7">
        {WEEKDAYS.map(day => (
          <div key={day} className="border-b border-[#d3d4dd] bg-[#f8f8fa] px-2 py-3 text-center text-[10px] font-black uppercase tracking-[0.16em] text-[#62657b] dark:border-white/[0.08] dark:bg-transparent dark:text-white/70">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7">
        {days.map((day, idx) => {
          const dayEvents = getEventsForDay(day);
          const dayEntries = getEntriesForDay(day);
          const inMonth = isSameMonth(day, currentMonth);
          const today = isSameDay(day, calendarToday);
          const dateStr = format(day, 'yyyy-MM-dd');
          const isDragOver = dragOverDate === dateStr;

          return (
            <div
              key={idx}
              className={`min-h-[128px] border-b border-r border-[#e6e7ef] p-2 transition-colors dark:border-white/[0.06] ${
                !inMonth ? 'bg-[#f8f8fa] dark:bg-black/20' : 'bg-white dark:bg-[#161616]'
              } ${idx % 7 === 0 ? 'border-l-0' : ''} ${
                onCreateEvent && inMonth ? 'cursor-pointer hover:bg-[#f1f2f6] dark:hover:bg-[#1f1f1f]' : ''
              } ${isDragOver ? 'bg-[#e3f5eb] ring-2 ring-inset ring-[#22c55e] dark:bg-[#12331f]' : ''}`}
              onClick={() => {
                if (onCreateEvent && inMonth) onCreateEvent(dateStr);
              }}
              onDragOver={onEventDateChange ? (e) => handleDragOver(e, dateStr) : undefined}
              onDragLeave={onEventDateChange ? handleDragLeave : undefined}
              onDrop={onEventDateChange ? (e) => handleDrop(e, dateStr) : undefined}
            >
              <div className="flex items-center justify-between mb-1">
                <span className={`inline-flex items-center justify-center h-6 w-6 rounded-full text-xs font-medium ${
                  today
                    ? 'bg-[#22c55e] text-black'
                    : inMonth
                      ? 'text-[#474a65] dark:text-white'
                      : 'text-[#9698aa] dark:text-white/[0.22]'
                }`}>
                  {format(day, 'd')}
                </span>
              </div>

              <div className="space-y-0.5">
                {dayEvents.map(event => {
                  const songLeader = songLeaderMap[event.id];
                  const time = formatTime12Hour(event.start_time);
                  const details = [event.title, format(day, 'EEE, MMM d, yyyy'), time, songLeader, day < calendarToday ? 'Past' : ''].filter(Boolean).join(' · ');
                  const setlistInfo = setlistInfoMap?.[event.id] || (setlistStatusMap?.[event.id] ? { status: setlistStatusMap[event.id], created_at: '', submitted_at: null } : undefined);
                  const hasApprovedSetlist = setlistInfo?.status === 'approved';
                  const isPastEvent = parseISO(event.event_date) < calendarToday;

                  const now = new Date();
                  const pendingAge = isSetlistPendingProcess(setlistInfo?.status)
                    ? describeSetlistReviewAge(setlistInfo?.submitted_at, now)
                    : null;
                  const proposalDueDate = event.proposal_due_date ? parseISO(event.proposal_due_date) : null;
                  const daysUntilDue = proposalDueDate ? differenceInDays(proposalDueDate, now) : null;
                  const isDueSoon = daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 3;
                  const isOverdue = daysUntilDue !== null && daysUntilDue < 0;

                  const setlistSubmittedAt = setlistInfo?.submitted_at ? parseISO(setlistInfo.submitted_at) : (setlistInfo?.created_at ? parseISO(setlistInfo.created_at) : null);
                  const wasSubmittedLate = hasApprovedSetlist && proposalDueDate && setlistSubmittedAt && setlistSubmittedAt > proposalDueDate;

                  const hasSubmittedProposal = Boolean(setlistInfo?.submitted_at) || isSetlistPendingProcess(setlistInfo?.status) || hasApprovedSetlist || setlistInfo?.status === 'rejected';
                  const showDueIndicator = (!hasSubmittedProposal && (isDueSoon || isOverdue)) || wasSubmittedLate;

                  const canDrag = !!onEventDateChange;
                  return (
                    <button
                      key={event.id}
                      draggable={canDrag}
                      onDragStart={canDrag ? (e) => handleDragStart(e, event.id) : undefined}
                      onClick={(e) => { e.stopPropagation(); onEventClick(event.id); }}
                      type="button" aria-label={details}
                      className={`group min-h-11 w-full break-words rounded-md px-2 py-1.5 text-left text-[12px] font-bold transition-colors ${
                        isPastEvent
                          ? 'bg-[#f1f2f6] text-[#62657b] hover:bg-[#e6e7ef] hover:text-[#474a65] dark:bg-white/[0.045] dark:text-white/70 dark:hover:bg-white/[0.10] dark:hover:text-white'
                          : 'bg-[#e6e7ef] text-[#474a65] hover:bg-[#d3d4dd] dark:bg-white/[0.08] dark:text-white/[0.82] dark:hover:bg-white/[0.13]'
                      } ${
                        canDrag ? 'cursor-grab active:cursor-grabbing' : ''
                      }`}
                      title={details}
                    >
                      {time && <span className="mb-0.5 block text-[11px] font-bold tabular-nums text-emerald-800 dark:text-emerald-300">{time}</span>}
                      {canDrag && <GripVertical className={`inline h-3 w-3 mr-0.5 opacity-0 group-hover:opacity-50 -ml-0.5 align-text-bottom ${isPastEvent ? 'text-[#62657b] dark:text-white/30' : ''}`} />}
                      {event.title}
                      {(hasApprovedSetlist || showDueIndicator) && (
                        <span
                          className={`inline-block ml-1 h-1.5 w-1.5 rounded-full ${
                            isPastEvent ? 'bg-[#9698aa] dark:bg-white/[0.24]' :
                            hasApprovedSetlist && !wasSubmittedLate ? 'bg-green-500' :
                            wasSubmittedLate ? 'bg-green-500' :
                            isOverdue ? 'bg-red-500' : 'bg-amber-500'
                          }`}
                          title={
                            hasApprovedSetlist && !wasSubmittedLate ? 'Setlist approved' :
                            wasSubmittedLate ? 'Setlist approved (submitted late)' :
                            isOverdue ? 'Proposal overdue' : 'Proposal due soon'
                          }
                        />
                      )}
                      {pendingAge && pendingAge.pendingDays !== null && (
                        <span className="ml-1 inline-flex rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-black text-amber-700 dark:text-amber-200">
                          Pending {pendingAge.pendingDays}d
                        </span>
                      )}
                    </button>
                  );
                })}
                {dayEntries.slice(0, 2).map((entry, i) => (
                  <div
                    key={i}
                    className={`flex items-center gap-0.5 truncate rounded-md px-1 py-0.5 text-[10px] font-semibold ${
                      entry.type === 'birthday'
                        ? 'bg-pink-50 text-pink-700 dark:bg-pink-500/[0.16] dark:text-pink-200'
                        : 'bg-orange-50 text-orange-700 dark:bg-orange-500/[0.16] dark:text-orange-200'
                    }`}
                  >
                    {entry.type === 'birthday' ? <Cake className="h-2.5 w-2.5 shrink-0" /> : <CalendarOff className="h-2.5 w-2.5 shrink-0" />}
                    <span className="truncate">{entry.name.split(' ')[0]}{entry.reason ? ` — ${entry.reason}` : ''}</span>
                  </div>
                ))}
                {dayEntries.length > 2 && (
                  <span className="px-1 text-[10px] font-semibold text-[#62657b] dark:text-white/[0.36]">+{dayEntries.length - 2} more</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

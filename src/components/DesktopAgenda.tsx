import { useDesktopListState } from '../hooks/useDesktopListState';
import { useState } from 'react';
import { addDays, addMonths, endOfMonth, endOfWeek, format, isSameMonth, parseISO, startOfMonth, startOfWeek } from 'date-fns';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { formatTime12Hour } from '../lib/timeFormat';
import type { Event } from '../types';

type AgendaEvent = Pick<Event, 'id' | 'title' | 'event_type' | 'event_date' | 'start_time'>;

interface DesktopAgendaProps {
  today: string;
  events: AgendaEvent[];
  openEvent: (id: string) => void;
}

// Only the upcoming events already loaded by Home are selectable. The Events
// directory is the source for the full calendar, including past services.
export function DesktopAgenda({ today, events, openEvent }: DesktopAgendaProps) {
  const [selectedId, setSelectedId] = useDesktopListState<string>('featured', '');
  const [monthOverride, setMonthOverride] = useState<Date>();
  const index = Math.max(0, events.findIndex(event => event.id === selectedId));
  const current = events[index];
  const eventDay = parseISO(current.event_date);
  const month = monthOverride ?? startOfMonth(eventDay);
  const start = startOfWeek(month);
  const lastDay = endOfWeek(endOfMonth(month));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter(day => day <= lastDay);
  const firstMonth = startOfMonth(parseISO(today));
  const lastMonth = startOfMonth(parseISO(events[events.length - 1].event_date));

  function selectEvent(event: AgendaEvent) {
    setSelectedId(event.id);
    setMonthOverride(undefined);
  }

  return (
    <section className="desktop-agenda" aria-label="Schedule preview">
      <div className="agenda-feature">
        <div aria-live="polite" aria-atomic="true">
          <p className="agenda-kicker">{index === 0 ? 'Up next' : 'Upcoming event'}</p>
          <h2 title={current.title}>{current.title || current.event_type}</h2>
          <div className="agenda-meta">
            <span><CalendarDays />{format(eventDay, 'EEE, MMM d')}</span>
            <span><Clock />{current.start_time ? formatTime12Hour(current.start_time) : 'Time TBA'}</span>
          </div>
        </div>
        <div className="agenda-actions">
          <button className="agenda-open" type="button" onClick={() => openEvent(current.id)}>
            View event <ArrowRight />
          </button>
          {events.length > 1 && (
            <div className="agenda-pager">
              <span>{index + 1} / {events.length}</span>
              <button type="button" aria-label="Previous event" onClick={() => selectEvent(events[(index + events.length - 1) % events.length])}><ChevronLeft /></button>
              <button type="button" aria-label="Next event" onClick={() => selectEvent(events[(index + 1) % events.length])}><ChevronRight /></button>
            </div>
          )}
        </div>
      </div>
      <section className="agenda-month" aria-label="Upcoming dates">
        <header>
          <h2 aria-live="polite">{format(month, 'MMMM yyyy')}</h2>
          <button type="button" aria-label="Previous month" disabled={month <= firstMonth} onClick={() => setMonthOverride(addMonths(month, -1))}><ChevronLeft /></button>
          <button type="button" aria-label="Next month" disabled={month >= lastMonth} onClick={() => setMonthOverride(addMonths(month, 1))}><ChevronRight /></button>
        </header>
        <div className="agenda-days">
          {['Su','Mo','Tu','We','Th','Fr','Sa'].map(label => <small key={label}>{label}</small>)}
          {days.map(day => {
            const key = format(day, 'yyyy-MM-dd');
            const matches = events.filter(event => event.event_date === key);
            const selected = key === current.event_date;
            const isToday = key === today;
            const label = format(day, 'MMMM d');
            if (!matches.length) {
              return <span key={key} aria-current={isToday ? 'date' : undefined} className={isSameMonth(day, month) ? '' : 'outside-month'}>{day.getDate()}</span>;
            }
            const next = (matches.indexOf(current) + 1) % matches.length;
            const description = label + ' · ' + matches.map(event => event.title || event.event_type).join(', ');
            return (
              <button key={key} type="button" title={description} aria-label={description} aria-pressed={selected}
                aria-current={isToday ? 'date' : undefined} onClick={() => selectEvent(matches[next])}>
                {day.getDate()}
              </button>
            );
          })}
        </div>
      </section>
    </section>
  );
}

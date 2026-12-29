import { useEffect, useState, type ReactNode } from 'react';
import { format, parseISO } from 'date-fns';
import { ChevronDown, ChevronRight, MessageCircle, Plus, Info, ArrowRight, AlertCircle, CheckCircle, Clock, Users } from 'lucide-react';
import { ServicePicker } from './PlanningUI';
import { supabase } from '../lib/supabase';
import type { EventPreparationInput } from '../lib/eventPreparation';
import { nextMeetingEvents, preparationTasks, type MeetingEvent } from '../lib/serviceMeeting';
import { formatTime12Hour } from '../lib/timeFormat';

const smallDate = (event: MeetingEvent) => format(parseISO(event.event_date), 'EEE, MMM d');
const dayAndTime = (event: MeetingEvent) => [smallDate(event), formatTime12Hour(event.start_time)].filter(Boolean).join(' · ');

export function ServicePrep({ events, now, preparation, onOpen, tools }: {
  events: MeetingEvent[];
  now: Date;
  preparation: Record<string, EventPreparationInput>;
  onOpen: (path: string) => void;
  tools?: (serviceId: string | undefined, select: (id: string) => void) => ReactNode;
}) {
  const [guide, setGuide] = useState(false);
  const [choice, select] = useState('');
  const upcoming = nextMeetingEvents(events, now);
  const event = upcoming.find(item => item.id === choice) ||
    (tools && upcoming.find(item => item.event_type === 'Sunday Service')) || upcoming[0];
  if (!event && !tools) return null;
  const input = event && preparation[event.id];
  const linked = event?.event_type === 'Rehearsals' && event.linked_event_id;
  const tasks = input && (!linked || preparation[linked]) ? preparationTasks(event, linked ?
    { ...input, setlistStatuses: preparation[linked].setlistStatuses } : input, now) : [];
  return (
    <section aria-label="Service prep" className="sp-scope sp-home">
      <div className="sp-home-head">
        <h2 className="sp-heading">{tools ? 'Team planning' : 'Service prep'}</h2>
        <button type="button" className="sp-link" aria-expanded={guide} onClick={() => setGuide(!guide)}>
          <Info />{guide ? 'Hide guide' : 'How it works'}
        </button>
      </div>
      {guide && <div className="sp-guide">
        <p><strong>Choose a service.</strong> Select its date or name below to switch events. Open the meeting to check availability, keys and song order.</p>
        {tools && <>
          <p><strong>Fill open roles.</strong> Choose Assign in Coverage or Rotation. Use Repeat to pick specific dates. Each assignment starts pending.</p>
          <p><strong>Schedule every Sunday.</strong> Open Coverage → Regulars and choose a member for a role. Use By quarter for instrumentalists. Skip a Sunday to leave it open for a substitute.</p>
          <p><strong>Prepare the set.</strong> In New Songs, mark songs the congregation is learning. Recent repeats still go through review.</p>
        </>}
        <p><strong>Keep everyone in sync.</strong> In the meeting, leaders can save a plan under What Changed. Confirmed members can share their practice status in Readiness after approval.</p>
        {tools && <p><strong>After the service,</strong> open Follow-ups to assign owners or see which areas come up repeatedly under Recurring.</p>}
      </div>}
      {event && <div className="sp-event-strip">
        <div className="sp-event-main">
          <ServicePicker events={upcoming} selected={event} onChange={select} />
          {!!tasks.length && <div className="sp-home-status" aria-live="polite">
            {tasks.map(item => {
              const urgent = /overdue|declined|needs revision/i.test(item);
              const Icon = urgent ? AlertCircle : /approved/i.test(item) ? CheckCircle : /pending/i.test(item) ? Clock : Users;
              return <span key={item} className={urgent ? 'needs-check' : ''}><Icon />{item}</span>;
            })}
          </div>}
        </div>
        <div className="sp-meeting-action">
          <button type="button" className="sp-btn sp-primary" onClick={() => onOpen('/events/' + event.id + '?prep=1')}>Open meeting <ArrowRight /></button>
          <small>{event.setlist_required === false ? 'Team availability' : 'Changes & readiness'}</small>
        </div>
      </div>}
      {tools && <div className="sp-home-tools">{tools(event?.id, select)}</div>}
    </section>
  );
}

export function AfterServiceMeeting({ orgId, eventId, today, openCount, onOpen, onDiscuss, logLabel, onLog }: {
  orgId: string;
  eventId: string;
  today: string;
  openCount: number;
  onOpen: (id: string) => void;
  onDiscuss: () => void;
  logLabel: string;
  onLog?: () => void;
}) {
  const [events, setEvents] = useState<MeetingEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let ignore = false;
    setFailed(false);
    setEvents(null);
    async function load() {
      const { data, error } = await supabase.from('events')
        .select('id,title,event_date,event_type,start_time,end_time,lifecycle_override,setlist_required,proposal_due_date,linked_event_id')
        .eq('org_id', orgId).gte('event_date', today).order('event_date').order('start_time').limit(50);
      if (ignore) return;
      if (error || !data) setFailed(true);
      else setEvents(nextMeetingEvents(data, new Date(), eventId));
    }
    void load().catch(() => { if (!ignore) setFailed(true); });
    return () => { ignore = true; };
  }, [attempt, eventId, orgId, today]);

  const next = events?.[0];
  const sunday = events?.find(item => item.event_type === 'Sunday Service');
  const options = [next, sunday].filter((item, i): item is MeetingEvent => !!item && (i === 0 || item.id !== next?.id));

  return (
    <section className="my-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.035]" aria-label="After-service meeting">
      <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white"><MessageCircle className="size-4 text-emerald-500" />After-service meeting</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-white/65">What went well? What should we change next time?</p>
      <div className="mb-3 mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {onLog && <button type="button" className="btn-primary min-h-11 !px-3 !text-sm" aria-haspopup="dialog" onClick={onLog}>
          <Plus className="size-4" /> {logLabel === 'Quick log' ? 'Log observations' : logLabel}
        </button>}
        <button type="button" onClick={onDiscuss} className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-emerald-800 dark:text-emerald-300">
          {onLog ? 'Discussion' : 'Discuss this service'}{openCount > 0 && ` · ${openCount} open`} <ChevronDown className="size-4" />
        </button>
      </div>
      <div className="mt-1 border-t border-gray-200 pt-3 dark:border-white/10">
        <p className="text-xs font-semibold text-gray-600 dark:text-white/65">Check availability, keys and arrangements</p>
        {failed ? <button type="button" className="btn-secondary mt-2" onClick={() => setAttempt(n => n + 1)}>Retry loading events</button>
          : !events ? <p role="status" className="py-2 text-sm">Finding upcoming dates…</p>
          : !next ? <p className="py-2 text-sm">No upcoming events scheduled.</p>
          : <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {options.map(item => (
              <button key={item.id} type="button" className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-left text-emerald-950 hover:bg-emerald-100 dark:bg-emerald-400/10 dark:text-emerald-100 dark:hover:bg-emerald-400/15" onClick={() => onOpen(item.id)}>
                <span className="min-w-0 flex-1"><span className="block text-xs">{dayAndTime(item)}</span><strong className="block truncate text-sm">Next {item.title}</strong></span>
                <ChevronRight className="size-4 shrink-0" />
              </button>
            ))}
          </div>}
      </div>
    </section>
  );
}

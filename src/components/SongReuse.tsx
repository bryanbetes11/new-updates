import { format, parseISO } from 'date-fns';
import { AlertTriangle, CheckCircle, Info } from 'lucide-react';
import { SONG_READINESS_RULE_DAYS, type SongReuseStatus } from '../lib/songReadiness';

const dateLabel = (date: string) => format(parseISO(date), 'MMM d, yyyy');

export function SongReuseBadge({ status, title, onOpen, className = '', introducing = false }: {
  introducing?: boolean;
  status: SongReuseStatus;
  title: string;
  onOpen?: () => void;
  className?: string;
}) {
  if (introducing) return (
    <span className="inline-flex shrink-0 flex-col items-center gap-1.5">
      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800 dark:bg-sky-400/15 dark:text-sky-200">Introducing</span>
      <SongReuseBadge status={status} title={title} onOpen={onOpen} className={className} />
    </span>
  );
  const recent = status.kind === 'recent';
  const unknown = status.kind === 'unknown';
  const Icon = recent ? AlertTriangle : unknown ? Info : CheckCircle;
  const color = recent
    ? 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-200 dark:ring-amber-400/30'
    : unknown
      ? 'bg-gray-100 text-gray-600 ring-gray-200 dark:bg-white/5 dark:text-gray-300 dark:ring-white/15'
      : 'bg-green-50 text-green-700 ring-green-200/70 dark:bg-green-950/60 dark:text-green-300 dark:ring-green-700/40';
  const style = `inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ${color} ${className}`;
  const content = <><Icon className="h-3 w-3 shrink-0" aria-hidden="true" />{status.label}</>;
  if (!onOpen) return <span className={style}>{content}</span>;
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Open song history for ${title}. ${status.label}${status.gap ? `, ${status.gap}` : ''}`}
      title={status.explanation}
      onClick={event => { event.stopPropagation(); onOpen(); }}
      className={`${style} min-h-6 transition-[filter,transform] hover:brightness-105 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400`}
    >
      {content}
    </button>
  );
}

export function SongReuseDetails({ status, eventDate, onOpenEvent }: {
  status: SongReuseStatus;
  eventDate: string;
  onOpenEvent?: (id: string) => void;
}) {
  const { usage, ruleDate } = status;
  const recent = status.kind === 'recent';
  return (
    <div className="space-y-3 text-xs leading-relaxed">
      <div className={`rounded-xl p-3 ring-1 ${recent
        ? 'bg-amber-50 text-amber-950 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-100 dark:ring-amber-400/25'
        : 'bg-gray-50 text-gray-700 ring-gray-200 dark:bg-white/5 dark:text-gray-200 dark:ring-white/10'}`}>
        {recent && <p className="mb-1 flex items-center gap-1.5 font-bold">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Repeat within {SONG_READINESS_RULE_DAYS} days
        </p>}
        <p>{recent && !onOpenEvent
          ? `The services are ${status.gap}. You can still add this song and propose it for review.`
          : status.explanation}</p>
      </div>
      {usage && (
        <>
          <dl className="flex flex-wrap justify-between gap-x-3 gap-y-2 text-gray-500 dark:text-gray-400">
            <div><dt>Last set</dt><dd className="font-semibold text-gray-900 dark:text-white">{dateLabel(usage.lastDate)}</dd></div>
            <div><dt>This event</dt><dd className="font-semibold text-gray-900 dark:text-white">{dateLabel(eventDate)}</dd></div>
            {ruleDate && <div><dt>Day {SONG_READINESS_RULE_DAYS}</dt><dd className="font-semibold text-gray-900 dark:text-white">{dateLabel(ruleDate)}</dd></div>}
          </dl>
          <div className="flex items-center gap-2 border-t border-gray-200 pt-2 dark:border-white/10">
            <div className="min-w-0 flex-1">
              <p className="text-gray-500 dark:text-gray-400">
                {usage.setlistCount === 1 ? '1 prior approved setlist' : `${usage.setlistCount} prior sets since ${dateLabel(usage.firstDate)}`}
              </p>
              <p className="break-words font-semibold text-gray-900 dark:text-white">
                {usage.eventTitle}{usage.eventType !== usage.eventTitle && ` · ${usage.eventType}`}
              </p>
            </div>
            {onOpenEvent && (
              <button type="button" onClick={() => onOpenEvent(usage.eventId)} className="btn-secondary min-h-10 shrink-0 text-xs">
                Open event
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function SongReuseNotice({ songs, reviewing }: {
  songs: { id: string; title: string; introducing?: boolean; status: SongReuseStatus }[];
  reviewing: boolean;
}) {
  const unknown = songs.find(song => song.status.kind === 'unknown');
  if (unknown) return (
    <p className="mb-3 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
      <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
      {unknown.status.explanation}
    </p>
  );
  const repeats = songs.filter(song => song.status.kind === 'recent');
  if (!repeats.length) return null;
  return (
    <aside className="mb-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900 dark:bg-amber-400/10 dark:text-amber-100">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-bold">{repeats.length} {repeats.length === 1 ? 'repeat' : 'repeats'} within {SONG_READINESS_RULE_DAYS} days</p>
        <ul className="my-1.5 space-y-1.5">
          {repeats.map(({ id, title, status, introducing }) => (
            <li key={id} className="break-words">
              <strong className="block sm:inline sm:mr-2">{title}{introducing && ' · Introducing'}</strong>
              <span>{status.label} · {status.gap} · {status.usage?.setlistCount} prior {status.usage?.setlistCount === 1 ? 'set' : 'sets'}</span>
            </li>
          ))}
        </ul>
        <p>{reviewing
          ? 'Check that each repeat fits this service before approving the setlist.'
          : 'Repeats are allowed with reviewer approval.'}</p>
      </div>
    </aside>
  );
}

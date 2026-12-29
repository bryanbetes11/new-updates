import { format, parseISO } from 'date-fns';
import { ChevronDown, ChevronRight, Users, Music, Mic, Drum, Guitar, KeyboardMusic, Volume2, Monitor, Lightbulb, MessageCircle, AudioLines, ListChecks } from 'lucide-react';
import { formatTime12Hour } from '../lib/timeFormat';
import type { MeetingEvent } from '../lib/serviceMeeting';
import './ServiceTools.css';

type Tool = 'coverage' | 'rotation' | 'songs' | 'followUps';

// Four small illustrations for the shortcuts on Home and in the tool headers.
export function ToolArt({ kind }: { kind: Tool }) {
  return <svg className={'sp-art sp-' + kind} width="44" height="44" viewBox="0 0 48 48"
    stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
    <rect x="4" y="5" width="39" height="39" rx="12" fill="currentColor" fillOpacity=".12" stroke="none" transform="rotate(-9 24 24)" />
    {kind === 'coverage' && <>
      <circle cx="31" cy="19" r="5" fill="var(--sp-solid)" />
      <path d="M27 28q10-5 13 6h-9" fill="var(--sp-solid)" />
      <circle cx="19" cy="18" r="6" fill="var(--sp-solid)" />
      <path d="M8 35c0-11 22-11 22 0Z" fill="var(--sp-solid)" />
      <path d="m32 10 3 3 6-7" strokeWidth="3" />
    </>}
    {kind === 'rotation' && <>
      <rect x="12" y="13" width="24" height="23" rx="5" fill="var(--sp-solid)" />
      <path d="M19 10v6m10-6v6M13 20h22M18 25h3m5 0h3m-11 5h3" />
      <path d="M6 25q-1 10 10 15m-6 1 6-1-2-6M41 24q3-11-8-16m5-1-5 1 1 5" />
    </>}
    {kind === 'songs' && <>
      <g transform="rotate(-8 24 24)">
        <rect x="11" y="9" width="24" height="30" rx="5" fill="var(--sp-solid)" />
        <path d="M18 32V21l11-2v11m-11-6 11-2" /><ellipse cx="16" cy="32" rx="2.8" ry="2" fill="currentColor" />
        <ellipse cx="27" cy="30" rx="2.8" ry="2" fill="currentColor" />
      </g>
      <path d="M36 5q0 7 6 8-6 1-6 8-1-7-7-8 6-1 7-8Z" fill="var(--sp-solid)" />
    </>}
    {kind === 'followUps' && <>
      <path d="M10 12h22a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H20l-8 6v-6h-2a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4Z" fill="var(--sp-solid)" />
      <path d="M13 20h16M13 25h9" />
      <circle cx="35" cy="31" r="9" fill="var(--sp-solid)" />
      <path d="m31 31 3 3 5-6" />
    </>}
  </svg>;
}

export function ToolButton({ kind, label, hint, onClick, count }: {
  kind: Tool; label: string; hint: string; onClick: () => void; count?: number;
}) {
  return <button type="button" className="sp-launch" onClick={onClick} aria-haspopup="dialog">
    <ToolArt kind={kind} />
    <span className="sp-launch-copy">
      <strong>{label}{!!count && <span className="sp-count">{count}</span>}</strong>
      <small>{hint}</small>
    </span>
    <ChevronRight className="sp-launch-arrow" />
  </button>;
}

export function ServicePicker({ events, selected, onChange, disabled }: {
  events: MeetingEvent[]; selected: MeetingEvent; onChange: (id: string) => void; disabled?: boolean;
}) {
  const day = parseISO(selected.event_date);
  const title = selected.event_type && selected.event_type !== 'Custom' ? selected.event_type : selected.title;
  return <label className="sp-picker">
    <span aria-hidden="true" className="sp-date"><strong>{format(day, 'MMM')}</strong><b>{format(day, 'd')}</b></span>
    <span className="sp-picker-copy">
      <span className="sp-picked-title"><strong>{title}</strong><ChevronDown /></span>
      <span className="sp-muted">{[format(day,'EEEE'), formatTime12Hour(selected.start_time),
        title !== selected.title && selected.title].filter(Boolean).join(' · ')}</span>
    </span>
    <select aria-label="Service to plan" value={selected.id} onChange={e => onChange(e.target.value)} disabled={disabled}>
      {events.map(item => <option key={item.id} value={item.id}>
        {[format(parseISO(item.event_date), 'EEE, MMM d, yyyy'), item.event_type, formatTime12Hour(item.start_time),
          item.title !== item.event_type && item.title].filter(Boolean).join(' · ')}
      </option>)}
    </select>
  </label>;
}

const icons = {
  'Song Leader': Mic, 'Backup Vocals': Users, Drums: Drum, Guitar, Bass: Guitar, Keys: KeyboardMusic,
  Audio: Volume2, Lights: Lightbulb, Visuals: Monitor, sound: AudioLines, instruments: Guitar, lighting: Lightbulb,
  service_flow: ListChecks, team: Users, other: MessageCircle,
};
export function AreaIcon({ name }: { name: string }) {
  const Icon = Object.prototype.hasOwnProperty.call(icons, name) ? icons[name as keyof typeof icons] : Music;
  const tone = ['Audio','Lights','Visuals','sound','lighting'].includes(name) ? 'rotation'
    : ['Song Leader','Backup Vocals','team'].includes(name) ? 'coverage' : name === 'other' ? 'followUps' : 'songs';
  return <span className={'sp-glyph sp-' + tone} aria-hidden="true"><Icon /></span>;
}

export function Initials({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const letters = [parts[0], ...(parts.length > 1 ? parts.slice(-1) : [])].map(s => s[0]).join('').toUpperCase();
  const tone = ['coverage','rotation','songs','followUps'][name.charCodeAt(0) % 4];
  return <span aria-hidden="true" className={'sp-glyph sp-initials sp-' + tone}>{letters}</span>;
}

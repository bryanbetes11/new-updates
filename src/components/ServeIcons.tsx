// ServeSync symbols. Filled 24-unit silhouettes, with transparent details made
// by even-odd subpaths. Separate paths deliberately overlap at the joins.
import { forwardRef } from 'react';
import type { LucideProps } from 'lucide-react';

type Part = string | { d: string; transform: string };
const position = (d: string, transform: string) => ({ d, transform });
const rotate = (d: string, angle: number) => position(d, 'rotate(' + angle + ' 12 12)');
const dot = (x: number, y: number, r: number) =>
  `M${x-r} ${y}a${r} ${r} 0 1 1 ${2*r} 0a${r} ${r} 0 1 1 -${2*r} 0Z`;
const box = (x: number, y: number, w: number, h: number, r = 1) =>
  `M${x+r} ${y}H${x+w-r}q${r} 0 ${r} ${r}V${y+h-r}q0 ${r} -${r} ${r}H${x+r}q-${r} 0 -${r} -${r}V${y+r}q0 -${r} ${r} -${r}Z`;

function symbol(name: string, ...parts: Part[]) {
  const drawing = parts.map((part, i) =>
    typeof part === 'string' ? <path key={i} d={part} /> : <path key={i} {...part} />,
  );
  const Icon = forwardRef<SVGSVGElement, Omit<LucideProps, 'absoluteStrokeWidth'>>(
    ({ size = 24, color = 'currentColor', ...props }, ref) => (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        {...props}
        fill={color}
        fillRule="evenodd"
        stroke="none"
        focusable="false"
        aria-hidden={props['aria-label'] ? undefined : true}
        data-serve-icon={name}
      >
        {drawing}
        {props.children}
      </svg>
    ),
  );
  Icon.displayName = name;
  return Icon;
}

const disc = dot(12, 12, 10.5);
const tile = box(2, 2, 20, 20, 5);
const plus =
  'M10.6 4a1.4 1.4 0 0 1 2.8 0v6.6H20a1.4 1.4 0 0 1 0 2.8h-6.6V20a1.4 1.4 0 0 1-2.8 0v-6.6H4a1.4 1.4 0 0 1 0-2.8h6.6Z';
const tick =
  'M4.6 12.9Q3.4 11.7 4.5 10.7Q5.5 9.7 6.6 10.7L10 14.2L17.9 5.8Q19 4.7 20 5.8Q21 6.7 20 7.9L11.2 17.5Q10 18.8 8.8 17.5Z';
const smallCheck = 'M6 12.7l1.7-1.8 3 3 5.9-6.2 1.8 1.7-7.7 8Z';
const xMark = 'M7 8.7 8.7 7l3.3 3.3L15.3 7 17 8.7 13.7 12l3.3 3.3-1.7 1.7-3.3-3.3L8.7 17 7 15.3l3.3-3.3Z';
const bang = box(10.65, 6, 2.7, 8, 1.35) + dot(12, 16.9, 1.45);
const arrow =
  'M13 4.1q1-1.1 2.1 0l7 6.9q1 1 0 2l-7 6.9q-1.1 1.1-2.1 0t0-2l4.6-4.5H3a1.4 1.4 0 1 1 0-2.8h14.6L13 6.1q-1-1 0-2Z';
const chevron = 'M8 3.3q1-1 2.1 0l7.6 7.7q1 1 0 2l-7.6 7.7q-1.1 1-2.1 0t0-2.1l6.5-6.6L8 5.4Q7 4.3 8 3.3Z';
const swap =
  'M1 8q0-1.35 1.5-1.35H17L14.4 4a1.3 1.3 0 0 1 1.9-1.8l4.8 4.9q.8.9 0 1.8l-4.8 4.8a1.3 1.3 0 0 1-1.9-1.8L17 9.35H2.5Q1 9.35 1 8Z';
const dots = [4.6, 12, 19.4].map((x) => dot(x, 12, 2.15)).join('');
export const Home = symbol(
  'Home',
  'M1.1 10.8q-.7-1 .4-2L10 1.9q2-1.6 4 0l8.5 6.9q1.1 1 .4 2t-2.1.4v8.2q0 2.6-2.6 2.6h-4v-7q0-1.2-1.2-1.2h-2q-1.2 0-1.2 1.2v7h-4q-2.6 0-2.6-2.6v-8.2q-1.4.6-2.1-.4Z',
);
export const Plus = symbol('Plus', plus);
export const CloseIcon = symbol('CloseIcon', 'M4.4 4.4a1.5 1.5 0 0 1 2.1 0L12 9.9l5.5-5.5a1.5 1.5 0 0 1 2.1 2.1L14.1 12l5.5 5.5a1.5 1.5 0 0 1-2.1 2.1L12 14.1l-5.5 5.5a1.5 1.5 0 0 1-2.1-2.1L9.9 12 4.4 6.5a1.5 1.5 0 0 1 0-2.1Z');
export const Minus = symbol('Minus', box(3, 10.5, 18, 3, 1.5));
export const Check = symbol('Check', tick);
export const CheckCheck = symbol(
  'CheckCheck',
  position(tick, 'translate(-2 2) scale(.8)'),
  position(tick, 'translate(6 2) scale(.8)'),
);
export const CheckCircle = symbol('CheckCircle', disc + smallCheck);
export const CheckCircle2 = CheckCircle;
export const XCircle = symbol('XCircle', disc + xMark);
export const CheckSquare = symbol('CheckSquare', tile + smallCheck);
export const Square = symbol('Square', tile + box(4.7, 4.7, 14.6, 14.6, 2.6));
export const Circle = symbol('Circle', disc);
export const Info = symbol('Info', disc + dot(12, 7.2, 1.5) + box(10.7, 10, 2.6, 8, 1.3));
export const AlertCircle = symbol('AlertCircle', disc + bang);
export const AlertTriangle = symbol(
  'AlertTriangle',
  'M10 3Q12-.3 14 3L23 19Q24 22 21 22H3Q0 22 1 19Z' + box(10.75, 8, 2.5, 7) + dot(12, 18, 1.35),
);
export const MoreHorizontal = symbol('MoreHorizontal', dots);
export const CircleEllipsis = symbol('CircleEllipsis', dot(12, 12, 11) + [7, 12, 17].map(x => dot(x, 12, 1.5)).join(''));
export const Archive = symbol('Archive', box(1, 3, 22, 5, 1.6), box(3, 9.5, 18, 12, 2.5) + box(8, 12, 8, 2, 1));
export const MoreVertical = symbol('MoreVertical', rotate(dots, 90));
export const GripVertical = symbol(
  'GripVertical',
  [5, 12, 19].map((y) => dot(8.5, y, 2.1) + dot(15.5, y, 2.1)).join(''),
);
export const ArrowRight = symbol('ArrowRight', arrow);
export const ArrowLeft = symbol('ArrowLeft', rotate(arrow, 180));
export const ArrowDown = symbol('ArrowDown', rotate(arrow, 90));
export const ArrowUp = symbol('ArrowUp', rotate(arrow, -90));
export const ArrowUpRight = symbol('ArrowUpRight', 'M6 4.5Q6 3 7.5 3h12Q21 3 21 4.5v12a1.5 1.5 0 0 1-3 0V8L5.7 20.3a1.45 1.45 0 0 1-2-2L16 6H7.5Q6 6 6 4.5Z');
export const ArrowLeftRight = symbol('ArrowLeftRight', swap, rotate(swap, 180));
export const ArrowUpDown = symbol('ArrowUpDown', rotate(swap, 90), rotate(swap, -90));
export const ChevronRight = symbol('ChevronRight', chevron);
export const ChevronLeft = symbol('ChevronLeft', rotate(chevron, 180));
export const ChevronUp = symbol('ChevronUp', rotate(chevron, -90));
export const ChevronDown = symbol('ChevronDown', rotate(chevron, 90));
const turn = 'M3 3q0-2 3-1v7q0 3 3 3h8l-3-3 2-2 6 6q.6.6 0 1.2L16 20l-2-2 3-3H9q-6 0-6-6Z';
export const CornerDownRight = symbol('CornerDownRight', turn);
export const CornerUpLeft = symbol('CornerUpLeft', rotate(turn, 180));

const lens = dot(10.3, 10.3, 8.8) + dot(10.3, 10.3, 5.8);
const handle = 'M14.6 17 17 14.6l5.5 5.5q1.2 1.2 0 2.4t-2.4 0Z';
export const Search = symbol('Search', lens, handle);
export const ZoomIn = symbol('ZoomIn', lens, handle, position(plus, 'translate(5.2 5.2) scale(.425)'));
export const ZoomOut = symbol('ZoomOut', lens, handle, box(6.6, 9.2, 7.4, 2.2));
const calendar = box(1.4, 3.4, 21.2, 19, 4) + box(3.8, 8, 16.4, 1.9, 0.9);
const loops = box(5.4, 1, 2.7, 5) + box(16, 1, 2.7, 5);
const days = [6.8, 12, 17.2].map((x) => dot(x, 13.5, 1.45) + dot(x, 18.1, 1.45)).join('');
const strike = 'M2 1.7q.8-.8 1.8 0l18.5 18.5a1.4 1.4 0 0 1-2 2L1.8 3.8Q1 2.7 2 1.7Z';
export const Calendar = symbol('Calendar', calendar + [6.8, 12, 17.2].map(x => box(x - 1.55, 12, 3.1, 3.1, 1)).join('') + box(5.25, 16.7, 3.1, 3.1) + box(10.45, 16.7, 3.1, 3.1), loops);
export const CalendarDays = symbol('CalendarDays', calendar + days, loops);
export const CalendarCheck = symbol('CalendarCheck', calendar + 'M6 15l1.8-1.8 3 2.8 5.2-5 1.8 1.7-7 6.9Z', loops);
export const CalendarX = symbol(
  'CalendarX',
  calendar + 'M8 13l1.7-1.7 2.3 2.3 2.3-2.3L16 13l-2.3 2.3 2.3 2.3-1.7 1.7L12 17l-2.3 2.3L8 17.6l2.3-2.3Z',
  loops,
);
export const CalendarOff = symbol('CalendarOff', 'M2 6L18 22H6q-4 0-4-4ZM6 3h12q4 0 4 4v12Z', loops, strike);
const hands = 'M10.7 6q1.3-1.5 2.6 0v5.4l4 2.5q.6 2.3-1.5 2.2L10.7 13Z';
export const Clock = symbol('Clock', disc + hands);
export const Clock3 = Clock;
export const CalendarClock = symbol(
  'CalendarClock',
  'M1 7q0-4 4-4h13q4 0 4 4v4A7.5 7.5 0 0 0 11 21H5q-4 0-4-4Z' + box(4, 7, 15, 2),
  loops,
  position(disc + hands, 'translate(10.1 10.1) scale(.55)'),
);
export const Timer = symbol(
  'Timer',
  dot(12, 13.8, 9) + box(10.9, 7.5, 2.2, 7),
  box(8, 1, 8, 2.7),
  box(10.5, 3, 3, 3),
  rotate(box(10.5, 1.4, 3, 4), 50),
);
const shield = 'M2.2 5q0-1.4 1.5-1.6L12 1l8.3 2.4q1.5.2 1.5 1.6v4Q22 18 12 23Q2 18 2.2 9Z';
export const Shield = symbol('Shield', shield);
export const ShieldAlert = symbol('ShieldAlert', shield + bang);
export const ShieldCheck = symbol('ShieldCheck', shield + smallCheck);
const bell = 'M2.8 16C3 14 5 15 5 10Q5 3 12 3T19 10C19 15 21 14 21.2 16Q21.5 18 19 18H5Q2.5 18 2.8 16Z';
const clapper = 'M8.6 19.7h6.8c-.6 4.3-6.2 4.3-6.8 0Z' + dot(12, 3, 2.1);
export const Bell = symbol('Bell', bell, clapper);
const ring = 'M1 10Q.5 4 5 1.5q1-.3 1.5 1.6Q3.3 6 3.3 10Z';
export const BellRing = symbol('BellRing', bell, clapper, ring, position(ring, 'translate(24) scale(-1 1)'));
export const BellOff = symbol('BellOff', 'M5 9l9 9H4q-2 0-1-2l2-4ZM8 4Q19 0 19 11l1 5Z', strike, clapper);
const chat =
  'M12 2C5 2 1 6.1 1 11.2q0 4.6 3.8 7L3.4 22q-.1.7.7.5l5.7-2.3C17.6 21 23 17 23 11.2 23 6.1 18.5 2 12 2Z';
const typing = [7, 12, 17].map((x) => dot(x, 11.3, 1.38)).join('');
export const MessageCircle = symbol('MessageCircle', chat + typing);
export const MessageSquare = symbol('MessageSquare', box(1, 2, 22, 17, 5) + typing, 'M4 17v6l8-6Z');
export const Mail = symbol(
  'Mail',
  'M2 4Q3 3 5 3h14q2 0 3 1l-10 8ZM1 6.4l10 8q1 1 2 0l10-8V17q0 4-4 4H5q-4 0-4-4Z',
);
export const Send = symbol(
  'Send',
  'M1.5 10.5 21 1.3q2.1-1 1.7 1.5l-5 19q-.6 2-2.2.5L11 16l-4 4v-6l10-8-11 6.3-4.5-.2q-1.9-.4 0-1.6Z',
);
export const Megaphone = symbol(
  'Megaphone',
  'M1 10q0-3 3-3h3v9H4q-3 0-3-3ZM9 7l10-5v19L9 16ZM4 17h4l2 5H6Z',
  dot(19.2, 11.5, 4),
);
export const Phone = symbol(
  'Phone',
  'M3 2q5-2 6 1l1.3 4q.4 1.3-2.5 3.6a15 15 0 0 0 5.8 5.8q2.3-3 3.6-2.5l4 1.3q3 1 1 6Q20 25 12 20 3 15 1.5 5.5 1 3 3 2Z',
);
export const Layers3 = symbol(
  'Layers3',
  'M1.8 6.6 11 1.7q1-.5 2 0l9.2 4.9q1.5.8 0 1.6L13 13q-1 .5-2 0L1.8 8.2q-1.5-.8 0-1.6Z',
  'M1 11l1.6-1 9.4 5 9.4-5 1.6 1v1.5L12 18 1 12.5Z',
  'M1 16l1.6-1 9.4 5 9.4-5 1.6 1v1.5L12 23 1 17.5Z',
);
export const Newspaper = symbol(
  'Newspaper',
  box(1, 3, 18, 18, 3) +
    box(4, 6, 12, 2) +
    box(4, 10, 5, 5) +
    box(11, 10, 5, 2) +
    box(11, 14, 5, 1.7) +
    box(4, 17, 12, 1.7),
  'M21 7h2v10q0 4-3 4l1-3Z',
);
export const Church = symbol(
  'Church',
  'M5 10l7-4 7 4v12h-5v-6a2 2 0 0 0-4 0v6H5ZM1 15l2.5-2v9H1ZM23 15l-2.5-2v9H23Z' + dot(12, 10.5, 1.5),
  box(11, 0.5, 2, 7),
  box(8.8, 2, 6.4, 2),
);

const head = dot(12, 7.3, 5.2);
const body = 'M2.6 20Q3 13.9 12 13.9T21.4 20q0 2-2 2H4.6q-2 0-2-2Z';
const person = head + body;
const leftPerson = position(person, 'translate(-1 3) scale(.8)');
export const User = symbol('User', person);
export const Users = symbol(
  'Users',
  leftPerson,
  'M11.8 3a5 5 0 1 1 3 8.9 6 6 0 0 0-3-8.9ZM14 13.4q9-.2 9 6.5H18q-.5-4.4-6.4-5.7Z',
);
export const Users2 = Users;
export const UserCheck = symbol('UserCheck', leftPerson, position(tick, 'translate(12 2) scale(.55)'));
export const UserPlus = symbol('UserPlus', leftPerson, position(plus, 'translate(11.45 1.6) scale(.55)'));
export const UserX = symbol('UserX', leftPerson, position(xMark, 'translate(6.5 -3.7) scale(.98)'));
const cog =
  'M9 3l.8-2h4.4l.8 2 1.7.7 2.3-.8 3 3-1.1 2.4.6 1.6L23 10v4l-2 .8-.7 1.7.8 2.3-3 3-2.3-1.1-1.6.7L14 23h-4l-.8-2-1.7-.7-2.3.8-3-3 1.1-2.3-.7-1.6L1 14v-4l2-.8.7-1.7-.8-2.3 3-3 2.3 1.1Z' +
  dot(12, 12, 4.2);
export const Settings = symbol('Settings', cog);
export const UserCog = symbol('UserCog', leftPerson, position(cog, 'translate(12.5 1.5) scale(.47)'));
const sliders = (y: number) => box(1.5, y - 1.35, 21, 2.7, 1.3);
export const SlidersHorizontal = symbol(
  'SlidersHorizontal',
  sliders(7),
  sliders(17),
  dot(8, 7, 3.7) + dot(16, 17, 3.7),
);
export const Settings2 = SlidersHorizontal;
const lock = box(3, 10, 18, 13, 3);
const shackle = 'M5 11V8A7 7 0 0 1 19 8v3h-3V8a4 4 0 0 0-8 0v3Z';
export const Lock = symbol('Lock', lock, shackle);
export const LockKeyhole = symbol('LockKeyhole', lock + 'M10.9 17a2 2 0 1 1 2.2 0v2.5h-2.2Z', shackle);
export const Unlock = symbol('Unlock', lock, 'M5 11V8A7 7 0 0 1 19 8h-3a4 4 0 0 0-8 0v3Z');
export const KeyRound = symbol('KeyRound', dot(15.5, 8.5, 7.4) + dot(17, 7, 2.4), 'M11 9 1 19v4h5v-3h3v-3h2l4-4Z');
export const Eye = symbol(
  'Eye',
  'M.6 12Q5 3.9 12 3.9T23.4 12Q19 20.1 12 20.1T.6 12Z' + dot(12, 12, 5),
  dot(12, 12, 2.6),
);
export const EyeOff = symbol(
  'EyeOff',
  'M.6 12q1.5-3 4-4.4L17 19.8Q7 22 .6 12ZM7.8 4.9Q17 1 23.4 12q-.9 2.4-3.7 4.8l-3-3a5 5 0 0 0-6.4-6.4Z',
  strike,
);
const exitDoor = 'M14 2h5q3 0 3 3v14q0 3-3 3h-5v-3h4q1 0 1-1V6q0-1-1-1h-4Z';
export const LogIn = symbol('LogIn', exitDoor, position(arrow, 'translate(0 2.4) scale(.8)'));
export const LogOut = symbol('LogOut', rotate(exitDoor, 180), position(arrow, 'translate(5 2.4) scale(.8)'));
const file = 'M3 4q0-3 3-3h8v5q0 2 2 2h5v12q0 3-3 3H6q-3 0-3-3ZM16 1.3 21 6h-5Z';
const writing = box(6, 10.5, 12, 2.2) + box(6, 15.4, 9, 2.2);
const note = 'M10 5q0-1.7 1.7-2.1L19 1.2q1.5-.4 1.5 1.1v2.4q0 1-1.1 1.3L13 7.5v10.7a5 4.2-14 1 1-3-3.9Z';
export const FileText = symbol('FileText', file + writing);
export const FileCheck = symbol('FileCheck', file + 'M6 14.6l1.7-1.7L11 16l5-5.5 1.9 1.6L11 19.6Z');
export const FileMusic = symbol('FileMusic', file + 'M11 10l6-1v3l-3.5.5v5a3.2 2.8 0 1 1-2.5-2.7Z');
export const StickyNote = symbol(
  'StickyNote',
  'M2 6q0-4 4-4h12q4 0 4 4v8h-5q-3 0-3 3v5H6q-4 0-4-4ZM16 22v-5q0-1 1-1h5Z',
);
export const Copy = symbol('Copy', box(7, 7, 15, 15, 3), 'M5 17q-4 0-4-4V5q0-4 4-4h8q4 0 4 4H8Q5 5 5 8Z');
const clip = box(3, 3, 18, 20, 3) + box(7, 2, 10, 4);
export const ClipboardCheck = symbol('ClipboardCheck', clip + smallCheck, box(8, 1, 8, 4));
export const ClipboardPaste = symbol('ClipboardPaste', clip + writing, box(8, 1, 8, 4));
export const BookOpen = symbol('BookOpen', 'M1 3q6-1.4 10 1.5v17Q7 19 1 20ZM23 3q-6-1.4-10 1.5v17q4-2.5 10-1.5Z');
export const Save = symbol(
  'Save',
  'M2 5q0-3 3-3h12l5 5v12q0 3-3 3H5q-3 0-3-3Z' + box(6, 3, 10, 5) + box(6, 13, 12, 7, 2),
);
export const Trash2 = symbol(
  'Trash2',
  'M4 8h16l-1 12q-.2 3-3 3H8q-2.8 0-3-3Z' + box(8, 10, 2, 10) + box(14, 10, 2, 10),
  box(2, 4, 20, 2.6),
  box(8, 1, 8, 4, 2),
);
export const Pencil = symbol(
  'Pencil',
  'M2 17 15 4l5 5L7 22l-6 1ZM16.5 2.5l1-1q1.6-1.4 3.2 0l2 2q1 1.3-.2 2.8L21 7.7Z',
);
export const Edit3 = Pencil;
export const Paperclip = symbol(
  'Paperclip',
  'M20 6l-11 11a2 2 0 0 1-3-3L17 3a3.7 3.7 0 0 1 5.2 5.2L10 20.4a5.6 5.6 0 1 1-8-8L13 1.3l1.8 1.8L3.7 14.2a3.2 3.2 0 1 0 4.6 4.5L20.5 6.5a1.3 1.3 0 0 0-1.8-1.8L9 14.5l9.4-10Z',
);
const tray = 'M2 16h3v3h14v-3h3v3q0 3-3 3H5q-3 0-3-3Z';
export const Download = symbol('Download', tray, position(arrow, 'translate(21 .1) rotate(90) scale(.75)'));
export const Upload = symbol('Upload', tray, position(arrow, 'translate(3 17.5) rotate(-90) scale(.75)'));
export const Share2 = symbol(
  'Share2',
  dot(5, 12, 4) + dot(19, 5, 4) + dot(19, 19, 4),
  'M4 11l14-7 1 2.5L8 12l11 5.5-1 2.5-14-7Z',
);
export const ExternalLink = symbol(
  'ExternalLink',
  'M2 9q0-3 3-3h5v3H5v10h11v-5h3v5q0 3-3 3H5q-3 0-3-3ZM12 2h10v10h-3V7l-9 9-2-2 9-9h-5Z',
);

const screen = box(1, 4, 22, 16, 3);
const play = 'M5 4Q5 1 8 2.5l13 8q2.5 1.5 0 3l-13 8Q5 23 5 20Z';
const nextTrack = 'M3 5Q3 2 6 4l11 7q1.5 1 0 2L6 20q-3 2-3-1Z' + box(18, 3, 3.3, 18);
export const Music = symbol('Music', 'M7 6q0-1.8 1.6-2.1L20.5 1q1.5-.3 1.5 1.4V16a4.4 3.7-14 1 1-3-3.4V6.4l-9 2.2V19a4.4 3.7-14 1 1-3-3.4Z');
export const Music2 = symbol('Music2', note);
export const Play = symbol('Play', play);
export const PlayCircle = symbol('PlayCircle', disc + 'M9 6.5 18 12l-9 5.5Z');
export const Pause = symbol('Pause', box(4, 3, 6, 18, 1.8) + box(14, 3, 6, 18, 1.8));
export const SkipForward = symbol('SkipForward', nextTrack);
export const SkipBack = symbol('SkipBack', rotate(nextTrack, 180));
export const Video = symbol('Video', box(1, 4, 15, 16, 3.5), 'M18 9 22 6q1-.6 1 1v10q0 1.6-1 1l-4-3Z');
export const Camera = symbol(
  'Camera',
  box(1, 5, 22, 16, 4) + dot(12, 13, 5.4),
  dot(12, 13, 3.3),
  'M6 6l2-4h8l2 4Z',
);
export const Film = symbol(
  'Film',
  tile +
    [5, 17].map((x) => [5, 11, 17].map((y) => box(x, y, 2.2, 2.2, 0.4)).join('')).join('') +
    box(9, 5, 6, 6) +
    box(9, 13, 6, 6),
);
export const Captions = symbol(
  'Captions',
  screen + box(4, 9, 10, 2.3) + box(16, 9, 4, 2.3) + box(4, 14, 4, 2.3) + box(10, 14, 10, 2.3),
);
const pic = 'M3.5 18 9 11l3.5 4 3.5-5 4.5 8Z' + dot(6.8, 8, 2);
export const Image = symbol('Image', box(1, 2, 22, 20, 4) + pic);
export const ImageIcon = Image;
export const ImagePlus = symbol(
  'ImagePlus',
  position(screen + pic, 'translate(.4 4) scale(.8)'),
  position(plus, 'translate(12 -1) scale(.55)'),
);
export const Mic = symbol(
  'Mic',
  box(8, 1, 8, 14, 4),
  'M4 10H6.3a5.7 6.5 0 0 0 11.4 0H20q0 8-6.6 9v4h-2.8v-4Q4 18 4 10Z',
);
export const Headphones = symbol(
  'Headphones',
  'M1 13Q1 1 12 1t11 12v4q0 5-5 5h-2V11h4q-1-7-8-7t-8 7h4v11H6q-5 0-5-5Z',
);
const speaker = 'M1 9q0-1 1-1h4l5-5q1.7-1.6 1.7.8v16.4q0 2.4-1.7.8l-5-5H2q-1 0-1-1Z';
export const Volume2 = symbol(
  'Volume2',
  speaker,
  'M15 9l1.8-1.8q4.5 4.8 0 9.6L15 15q2.6-3 0-6ZM18.5 5.6l1.8-1.8q6.2 8.2 0 16.4l-1.8-1.8q4.7-6.4 0-12.8Z',
);
export const VolumeX = symbol('VolumeX', speaker, position(xMark, 'translate(8.2 1.2) scale(.9)'));
export const AudioLines = symbol(
  'AudioLines',
  [6, 14, 21, 12, 7].map((h, i) => box(1 + i * 4.7, 12 - h / 2, 3.2, h, 1.6)).join(''),
);
export const Drum = symbol(
  'Drum',
  'M2 10q10 3.6 20 0v8.5q0 1.8-2 2.4a26 26 0 0 1-16 0q-2-.6-2-2.4ZM4.5 13l2.3 5.4L9 14ZM9 20h6l-3-5.5ZM15 14l2.2 4.4 2.3-5.4Z',
  'M1 6.6C1 3 23 3 23 6.6S1 10.2 1 6.6Z',
  'M3 2.8Q2 1 4.4.8l7.3 6-2 1.6ZM21 2.8Q22 1 19.6.8l-7.3 6 2 1.6Z',
);
export const Guitar = symbol(
  'Guitar',
  'M5.3 11.2C7.7 11 6.5 8.3 9 7.3q2.1-1 4.4.5l4.3-4.3-.3-.8 3-2 2.9 2.9-2 3-.8-.3-4.3 4.3q1.5 2.3.5 4.4c-1 2.5-3.7 1.3-3.9 3.7C12 24.1 6.4 24 3 20.7S-.2 12 5.3 11.2Z' + dot(9.8, 13.9, 2.2),
);
export const KeyboardMusic = symbol(
  'KeyboardMusic',
  [6.8, 12, 17.2].reduce((shape, x) => shape + 'M' + (x - 1.45) + ' 6h2.9v8h-.8v6h-1.3v-6h-.8Z', screen),
);
export const Monitor = symbol('Monitor', box(1, 2, 22, 16, 3), box(10, 16, 4, 5), box(6, 20, 12, 2.6));
export const Smartphone = symbol(
  'Smartphone',
  box(5, 1, 14, 22, 3) + box(9, 19, 6, 1.8, 0.9) + box(10, 3, 4, 1.6, 0.8),
);
const panel = box(1, 3, 22, 18, 3) + box(7, 5, 1.8, 14, 0.8);
export const PanelLeftClose = symbol('PanelLeftClose', panel + 'M17 7.5 12 12l5 4.5Z');
export const PanelLeftOpen = symbol('PanelLeftOpen', panel + 'M13 7.5 18 12l-5 4.5Z');
export const PanelBottom = symbol('PanelBottom', screen + box(3, 12, 18, 2));
const chart = [7, 17, 12].map((h, i) => box(2 + 7 * i, 21 - h, 5, h, 1.6)).join('');
export const BarChart2 = symbol('BarChart2', chart);
export const BarChart3 = BarChart2;
export const LayoutGrid = symbol(
  'LayoutGrid',
  [2, 13].map((x) => box(x, 2, 9, 9, 2.5) + box(x, 13, 9, 9, 2.5)).join(''),
);
export const LayoutDashboard = symbol(
  'LayoutDashboard',
  box(2, 2, 9, 12, 2) + box(13, 2, 9, 7, 2) + box(2, 16, 9, 6, 2) + box(13, 11, 9, 11, 2),
);
const rows = [4, 10.5, 17].map((y) => box(8, y, 14, 3, 1.5)).join('');
export const List = symbol('List', rows + [5.5, 12, 18.5].map((y) => dot(3.7, y, 1.9)).join(''));
export const ListOrdered = symbol(
  'ListOrdered',
  rows + 'M2 3l3-1v6H3V4H2ZM1 10h5v2l-2 1.8h2v1.5H1v-2l2.5-1.8H1ZM1 17h5v5H1v-1.4h3v-.5H2v-1.2h2v-.5H1Z',
);
export const ListChecks = symbol(
  'ListChecks',
  rows,
  ...[1.9, 8.4, 14.9].map(y => position('M.6 3.4q.7-.8 1.4 0l.9.9L5.6 1.5q.7-.7 1.4 0t0 1.4L3.6 6.5q-.7.7-1.4 0L.6 4.8q-.7-.7 0-1.4Z', 'translate(-.3 ' + y + ')')),
);
export const ListMusic = symbol(
  'ListMusic',
  box(1, 4, 12, 3) + box(1, 10, 10, 3) + box(1, 16, 7, 3),
  position(note, 'translate(8 4) scale(.72 .87)'),
);
export const AlignLeft = symbol('AlignLeft', box(2, 4, 20, 3) + box(2, 10.5, 13, 3) + box(2, 17, 18, 3));
export const Filter = symbol('Filter', 'M1 4q0-1 1-1h20q2 0 .5 2L15 14v6l-6 3v-9L1 5Z');
export const Type = symbol('Type', 'M2 3h20v6h-3V6h-5v13h3v2H7v-2h3V6H5v3H2Z');
export const Bold = symbol(
  'Bold',
  'M5 2h8q9 0 6 8l-2 1q4 1 4 5 0 6-8 6H5ZM9 6v4h4a2 2 0 0 0 0-4ZM9 13v5h5a2.5 2.5 0 0 0 0-5Z',
);
export const Italic = symbol('Italic', 'M9 2h12v3h-4l-6 14h4v3H3v-3h4l6-14H9Z');

const wave = 'M1 15q11-10 22 0l-2 2q-9-8-18 0ZM5 19q7-6 14 0l-2 2q-5-4-10 0Z';
export const Wifi = symbol('Wifi', position(wave, 'translate(0 -4)'), dot(12, 20, 2.4));
export const WifiOff = symbol(
  'WifiOff',
  strike,
  'M1 11l3-2 2 2-3 2ZM6 7q9-4 17 4l-2 2Q15 7 8 9ZM5 15l3-2 2 2-3 2Z',
  dot(12, 20, 2),
);
const radioSide = 'M5 3l2 2q-7 7 0 14l-2 2Q-5 12 5 3ZM8 6l2 2q-4 4 0 8l-2 2Q2 12 8 6Z';
export const Radio = symbol('Radio', radioSide, rotate(radioSide, 180), dot(12, 12, 2.8));
export const Activity = symbol('Activity', 'M1 11h5L9 1h2l3 15 2-5h7v3h-5l-3 9h-2L9.6 8 8 14H1Z');
export const TrendingUp = symbol('TrendingUp', 'M1 18l8-9 4 4 6-7h-5V3h9v10h-3V9l-7 8-4-4-6 7Z');
export const Gauge = symbol(
  'Gauge',
  'M1 18a11 11 0 1 1 22 0q-.4 2-3 2H4q-2.6 0-3-2Z' + 'M10 13l8-5-4 8a2.5 2.5 0 1 1-4-3Z',
);
export const Target = symbol(
  'Target',
  disc + dot(12, 12, 7.5) + dot(12, 12, 5.5) + dot(12, 12, 3) + dot(12, 12, 1.5),
);
const arc = 'M1.5 12A10.5 10.5 0 1 0 12 1.5a1.6 1.6 0 1 0 0 3.2A7.3 7.3 0 1 1 4.7 12a1.6 1.6 0 0 0-3.2 0Z';
export const Loader = symbol('Loader', arc);
export const Loader2 = Loader;
const refresh = 'M22 2.7v7.2q0 1.1-1.1 1.1h-7.2q-1 0-.4-.9l2.9-2.9A7 7 0 0 0 5.4 10L2 10A10.3 10.3 0 0 1 18.5 4.9l2.6-2.6q.9-.6.9.4Z';
export const RefreshCw = symbol('RefreshCw', refresh, rotate(refresh, 180));
const reverse = 'M1 3l3 3A10 10 0 1 1 3 17l2.6-1.5A7 7 0 1 0 6 8l3 3H1Z';
export const RotateCcw = symbol('RotateCcw', reverse);
export const History = symbol('History', reverse, hands);
const corners = 'M1 9V4q0-3 3-3h5v3H4v5Z';
export const Maximize2 = symbol('Maximize2', ...[0, 90, 180, 270].map((a) => rotate(corners, a)));
export const ScanLine = symbol(
  'ScanLine',
  ...[0, 90, 180, 270].map((a) => rotate(corners, a)),
  box(2, 10.5, 20, 3),
);
const qr = box(2, 2, 9, 9, 2) + box(4.8, 4.8, 3.4, 3.4, 0.6);
export const QrCode = symbol(
  'QrCode',
  qr,
  rotate(qr, 90),
  rotate(qr, -90),
  'M13 13h4v4h-4ZM19 13h3v6h-3ZM13 19h4v3h-4ZM19 20h3v2h-3Z',
);
export const CreditCard = symbol('CreditCard', screen + box(2, 8, 20, 2.6, 0.4) + box(4, 14, 7, 2));
export const Building2 = symbol(
  'Building2',
  box(3, 1, 18, 22, 2) +
    [4, 9, 14].map((y) => box(6, y, 4, 3, 0.5) + box(14, y, 4, 3, 0.5)).join('') +
    box(10, 19, 4, 3.8, 0.2),
);
export const Crown = symbol('Crown', 'M1 5l6 5 5-8 5 8 6-5-3 13H4Z', box(4, 19.5, 16, 2.5));
export const Cake = symbol(
  'Cake',
  box(3, 9, 18, 12, 3) + 'M5 13q2 2 4 0 3 2 6 0 2 2 4 0v2q-2 2-4 0-3 2-6 0-2 2-4 0Z',
  box(1, 20, 22, 2),
  ...[6, 12, 18].map((x) => box(x - 1.4, 3, 2.8, 4)),
);
export const Flag = symbol('Flag', 'M3 3Q8 0 13 3t9-1v12q-5 3-9 1t-7 0v8H3Z');
export const FlaskConical = symbol(
  'FlaskConical',
  'M7 1h10v3h-2v5l7 11q1 3-2 3H4q-3 0-2-3L9 9V4H7ZM11 4v6l-3 5h8l-3-5V4Z',
);
export const Globe2 = symbol(
  'Globe2',
  disc + 'M4 11Q5 6 9 4.6 7.6 7 7.5 11ZM10 11Q10 7 12 4.4 14 7 14 11ZM16.5 11Q16.4 7 15 4.6 19 6 20 11ZM4 13H7.5Q7.6 17 9 19.4 5 18 4 13ZM10 13H14Q14 17 12 19.6 10 17 10 13ZM16.5 13H20Q19 18 15 19.4 16.4 17 16.5 13Z',
);
export const Languages = symbol(
  'Languages',
  'M1 4h6V1h3v3h6v3h-2q-1 4-4 7l2 2-2 2-2-2-6 4-1-3 5-3-3-5h3l2 3 3-5H1ZM12 22l4-12h3l4 12h-3l-.6-2h-4l-.5 2ZM16 18h3l-1.5-5Z',
);
export const Lightbulb = symbol(
  'Lightbulb',
  'M8 17Q8 15 6 13a7.4 7.4 0 1 1 12 0q-2 2-2 4Z',
  box(8.5, 18.7, 7, 2.4),
  box(10, 20, 4, 3),
);
export const MapPin = symbol('MapPin', 'M3 10a9 9 0 1 1 18 0q0 6-9 13Q3 16 3 10Z' + dot(12, 10, 3.5));
export const Pin = symbol('Pin', 'M13 2q1-1 2 0l7 7q1 1 0 2t-2 0l-.5-.5-4 4 .1 4q0 2-1.6.5L10.5 16 4 22q-1.7 1.3-2-.5 0-.5.6-1.1L8 13.5 5 10q-1.5-1.6.5-1.6l4 .1 4-4L13 4q-1-1 0-2Z');
export const Moon = symbol('Moon', 'M13 1a11 11 0 1 0 10 13Q9 17 13 1Z');
export const Sun = symbol(
  'Sun',
  dot(12, 12, 6),
  ...Array.from({ length: 8 }, (_, i) => rotate(box(10.75, 0.5, 2.5, 4), 45 * i)),
);
export const Heart = symbol('Heart', 'M12 22Q1 14 1 9C1 2 8 0 12 5 16 0 23 2 23 9q0 5-11 13Z');
export const Star = symbol('Star', 'M12 1l3.4 7 7.6 1-5.6 5.4 1.4 7.6-6.8-3.6L5.2 22l1.4-7.6L1 9l7.6-1Z');
const star = 'M10 3Q11 12 19 13 11 14 10 23 9 14 1 13 9 12 10 3Z';
export const Sparkles = symbol(
  'Sparkles',
  star,
  position(star, 'translate(14 -.5) scale(.45)'),
  position(star, 'translate(16 12) scale(.32)'),
);
export const PartyPopper = symbol(
  'PartyPopper',
  'M1 23l4-13 9 9ZM6 8l2-2 10 10-2 2ZM12 7l1-6h3l-2 6ZM16 8l4-5 2 2-5 5ZM18 11l5-1v3l-5 .5Z',
  dot(7, 2, 1.6),
  dot(21, 18, 1.5),
);
const face = disc + dot(8, 10, 1.5) + dot(16, 10, 1.5);
export const Smile = symbol('Smile', face + 'M6 14h12q-6 9-12 0Z');
export const Frown = symbol('Frown', face + 'M6 17q6-9 12 0l-2 1q-4-5-8 0Z');
export const Tag = symbol('Tag', 'M1 3q0-2 2-2h9l11 11-11 11L1 12Z' + dot(7, 7, 2.2));
const thumb = box(1, 10, 4.5, 12) + 'M7 10q4-3 5-9 5-1 4 7h5q3 0 2 4l-2 8q-.5 2-3 2H7Z';
export const ThumbsUp = symbol('ThumbsUp', thumb);
export const ThumbsDown = symbol('ThumbsDown', rotate(thumb, 180));
export const Wrench = symbol('Wrench', 'M11 9Q9 0 18 1l-4 5 4 4 5-4q1 9-8 7L6 22q-5 3-5-4Z');
export const Zap = symbol('Zap', 'M14 1 2 14h8l-1 9 13-14h-9Z');

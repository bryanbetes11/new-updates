import { useId } from 'react';
import { Calendar, Check, ListChecks, MessageCircle, Megaphone, Music, UserPlus, type LucideIcon } from 'lucide-react';

const jade = ['#44d6aa', '#087b62', '#063931', '#acffe6', '#1ac188', '#008060'];
const blue = ['#65c0ff', '#2267bd', '#102c69', '#bddfff', '#498fff', '#1855cb'];
const iris = ['#90acff', '#4659b2', '#22275e', '#d5e3ff', '#879cff', '#4c58c6'];
const violet = ['#d29cff', '#8352be', '#402159', '#f4d9ff', '#bb7ef8', '#7341c3'];
const amber = ['#ffcb7d', '#bb6431', '#5a291b', '#fff1ba', '#ffa33f', '#c95020'];
const teal = ['#62dbeb', '#187694', '#0a374e', '#b6f9ff', '#28afcf', '#006983'];

export function ShortcutArt({ icon: Icon, className = 'h-full w-12 shrink-0 min-[350px]:w-14 min-[375px]:w-[68px]' }: { icon: LucideIcon; className?: string }) {
  const id = useId();
  const [lit, mid, shade, rim, face, edge] = Icon === Check ? jade : Icon === Calendar ? blue :
    Icon === MessageCircle ? iris : Icon === ListChecks || Icon === Music ? violet :
    Icon === Megaphone ? amber : Icon === UserPlus ? jade : teal;
  const paint = (name: string) => `url(#${id}-${name})`;
  return (
    <svg aria-hidden="true" className={className} viewBox="0 0 68 68" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={id + '-ground'} x2=".65" y2="1">
          <stop stopColor={lit} /><stop offset=".52" stopColor={mid} /><stop offset="1" stopColor={shade} />
        </linearGradient>
        <linearGradient id={id + '-front'} x2=".35" y2="1">
          <stop stopColor={rim} /><stop offset=".45" stopColor={face} /><stop offset="1" stopColor={edge} />
        </linearGradient>
        <linearGradient id={id + '-white'} x2=".28" y2="1">
          <stop stopColor="white" /><stop offset=".55" stopColor="#fff" /><stop offset="1" stopColor={rim} />
        </linearGradient>
        <linearGradient id={id + '-lip'} x2=".4" y2="1">
          <stop stopColor="#fff" stopOpacity=".9" /><stop offset="1" stopColor="#fff" stopOpacity=".12" />
        </linearGradient>
        <radialGradient id={id + '-shadow'}>
          <stop stopColor={shade} stopOpacity=".9" /><stop offset="1" stopColor={shade} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path fill={paint('ground')} d="M0 0h68v68H0z" />
      <ellipse cx="35" cy="49" rx="31" ry="15" fill={paint('shadow')} />
      <g stroke={paint('lip')} strokeWidth="1.1" fill={paint('front')}>
        {Icon === Check ? (
          <g transform="rotate(-9 34 34)">
            <circle cx="34" cy="35" r="19" fill={edge} stroke="none" />
            <circle cx="34" cy="32.5" r="19" />
            <path d="M24.5 33l6.5 6.5 13-13" stroke="white" strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        ) : Icon === Calendar ? (
          <g transform="rotate(8 34 34)">
            <rect x="16" y="18" width="36" height="35" rx="8" fill={face} stroke="none" />
            <rect x="16" y="16" width="36" height="35" rx="8" fill={paint('white')} />
            <path d="M16 27v-3q0-8 8-8h20q8 0 8 8v3Z" />
            <path d="M25 14v6m18-6v6" stroke="white" strokeWidth="3.5" strokeLinecap="round" />
            <g fill={edge} stroke="none">
              {[23, 31.5, 40].map(x => <rect key={x} x={x} y="31.5" width="5" height="5" rx="1.3" />)}
              {[23, 31.5].map(x => <rect key={x} x={x} y="40" width="5" height="5" rx="1.3" />)}
            </g>
          </g>
        ) : Icon === MessageCircle ? (
          <>
            <path d="M39 26c10 0 17 6 17 14 0 4-2 7-5 10l1 6-8-3c-12 3-22-5-22-13 0-8 7-14 17-14Z" />
            <path d="M30 15c-10 0-19 7-19 16 0 5 2 9 6 12l-2 7 9-4c12 3 25-4 25-15 0-9-8-16-19-16Z" fill={paint('white')} />
            {[22, 30, 38].map(x => <circle key={x} cx={x} cy="31" r="2.2" fill={edge} stroke="none" />)}
          </>
        ) : (
          <>
            <rect x="19" y="14" width="33" height="35" rx="7" transform="rotate(13 35 32)" fill={rim} opacity=".84" />
            <g transform="rotate(-9 32 36)">
              <rect x="14.5" y="18" width="35" height="35" rx="8" />
              {Icon === ListChecks || Icon === Music ? (
                <path stroke="none" fill="white" d="M29 28l13-2v15c0 5-8 6-8 1 0-2 2-3 5-3v-8l-9 1.5v10c0 5-9 6-9 1 0-2 2-3.5 6-3.5V30q0-2 2-2Z" />
              ) : <Icon x="21" y="24.5" width="22" height="22" color="white" />}
            </g>
          </>
        )}
      </g>
    </svg>
  );
}


const scenes = [
  ['#0d6571', '#91d5c2', '#ffdfa0', '#4f9b94', '#246b70', '#11464d', '#092f37'],
  ['#a44761', '#fc946d', '#ffdf9a', '#d56b55', '#9f4752', '#592d4c', '#311f40'],
  ['#292669', '#8863c7', '#ffb9ab', '#8064b4', '#514383', '#34285b', '#1b1a43'],
  ['#16417c', '#60b4d8', '#ffe5cf', '#619ac2', '#345f9e', '#193f74', '#102447'],
  ['#618794', '#f7c184', '#fff4bf', '#d9975b', '#915645', '#663a3b', '#371e32'],
  ['#114e5d', '#3c9b92', '#f5d7b0', '#338d81', '#19645f', '#114447', '#082d38'],
];

// The upper left and bottom edge sit under the dashboard's date and preparation labels.
export function EventLandscape({ index }: { index: number }) {
  const id = useId();
  const [sky, haze, light, far, middle, near, ink] = scenes[index % scenes.length] ?? scenes[0];
  const lake = index % 3 === 0;
  const night = index % 3 === 2;
  const sunX = night ? 91 : lake ? 78 : 55;
  const sunY = night ? 39 : lake ? 54 : 58;
  return (
    <svg aria-hidden="true" viewBox="0 0 132 132" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id={id + '-sky'} x2="0" y2="1">
          <stop stopColor={sky} /><stop offset=".68" stopColor={haze} /><stop offset="1" stopColor={light} />
        </linearGradient>
        <linearGradient id={id + '-lake'} x2="0" y2="1">
          <stop stopColor={haze} /><stop offset="1" stopColor={near} />
        </linearGradient>
        <radialGradient id={id + '-glow'}>
          <stop stopColor={light} /><stop offset="1" stopColor={light} stopOpacity="0" />
        </radialGradient>
        <path id={id + '-tree'} d="M0 0 3 11 1 10 5 17 2 16 7 25 1 23 1 31H-1V23L-7 25 -2 16 -5 17 -1 10 -3 11Z" />
      </defs>
      <g transform={index % 6 >= 3 && !night ? 'translate(132 0) scale(-1 1)' : undefined}>
        <path fill={`url(#${id}-sky)`} d="M0 0h132v87H0z" />
        <circle cx={sunX} cy={sunY} r="51" opacity=".7" fill={`url(#${id}-glow)`} />
        {night ? <>
          <path d="M97 25a15 15 0 1 0 8 22 16 16 0 0 1-8-22" fill="#fff5d8" />
          <path fill="#fff" d="m66 19 1 3 3 1-3 1-1 3-1-3-3-1 3-1Zm47 12 1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" />
          <path stroke="#fff" strokeWidth="1.5" strokeLinecap="round" d="M14 35h.1M37 41h.1M58 10h.1M73 42h.1M107 12h.1M120 52h.1M46 31h.1M26 53h.1M60 55h.1" />
        </> : <>
          <circle cx={sunX} cy={sunY} r={lake ? 15 : 22} fill="#fff3c7" />
          <path fill={light} opacity=".48" d="M0 45q16 0 21 3l22 1H0ZM83 36l14-2 10-2 6 1 19-4v7ZM0 56l36-2 10 2 21 1H0Z" />
          {lake && <path stroke={near} strokeWidth="1.3" strokeLinecap="round" fill="none" d="M80 27q3 0 5 2 1-3 5-4m2-5q2 0 3 1 1-2 3-2M72 34l3 1 3-2" />}
        </>}
        {lake ? <>
          <path fill={far} d="M0 54 10 51 26 58 48 52 61 60 72 62 80 68 93 60 101 61 119 47 132 52V86H0Z" />
          <path fill={middle} d="M0 42 13 46 26 55 42 60 56 70 79 80 94 71 102 69 117 59 132 54V85H0Z" />
          <path fill={near} d="M0 59 16 62 33 74 51 77 64 83H0ZM132 66 104 77 84 83h48Z" />
          <path fill={`url(#${id}-lake)`} d="M0 83h132v49H0z" />
          <path stroke={light} strokeLinecap="round" d="M63 84h26m-20 2h14m-17 3h9m3 0h7m-14 3h10m-4 3h6m-12 4h7m-5 5h3" />
          <path fill={ink} d="M0 77 15 81 32 91 53 95 32 97 60 105 75 117 102 101 132 95v37H0Z" />
        </> : night ? <>
          <path fill={far} d="M0 63 18 55 30 61 39 60 54 68 74 56 84 59 102 49 132 60V132H0Z" />
          <path fill={middle} d="M0 48 21 59 34 64 50 75 63 78 77 73 91 64 105 61 119 52 132 44V132H0Z" />
          <path fill={near} d="M0 65q21 10 38 13t36 13l28-15 30-8v64H0Z" />
          <path fill={ink} d="M0 89q40 5 63 14 22-4 43-14l26-7v50H0Z" />
        </> : <>
          <path fill={far} d="M0 67q13-3 19 1l14 3 4 4H0ZM132 64 119 66 99 65 86 72 71 73 64 76h68Z" />
          <path fill={middle} d="M0 75h132v57H0z" />
          <path fill={haze} d="M0 75h132v4l-63-1 21 2-51 1 14-2-53 1Z" />
          <path stroke={light} strokeLinecap="round" d="M30 76h51m-42 2h29m-33 3h24m5 0h8m-33 3h12m4 0h15m-25 3h18m-22 3h8m5 0h10m-18 4h12m-3 4h7m-12 4h4" />
          <path fill={near} d="M0 71 14 73 22 78 0 79ZM132 56 119 61 94 64 86 69 82 77 69 82 76 85 104 86 88 91 132 89Z" />
          <path fill={ink} d="M0 91 12 89 26 93 29 99 45 105 57 121l24-12 13-11 19-7-4-7 23-10v58H0Z" />
          <path fill={light} d="M96 64l3-21h7l3 20Z" />
          <path fill={near} d="M103 44h3l3 19-5 1Z" />
          <path fill={ink} d="M97 43h11v2H97Zm1-1v-6h-2l6.5-5 6.5 5h-2v6Zm3 9h2v3h-2Zm-9 12v-6l3-3 3 3v6Z" />
          <path fill="#fff8be" d="M100 37h5v4h-5Z" />
        </>}
        {(night || lake) && <g fill={ink}>
          {[0, 6, 13, 19, 24, 33, 38, 44].map((x, i) => (
            <use key={x} href={'#' + id + '-tree'} transform={`translate(${x} ${(lake ? 87 : 95) + x * .31}) scale(${[1.6, 1, 1.26, .78, .92, .63, .42, .53][i]}) translate(0 -28)`} />
          ))}
        </g>}
      </g>
    </svg>
  );
}

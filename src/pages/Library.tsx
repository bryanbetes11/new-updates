import { useRef, type ElementType, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookOpen, ListChecks, Video } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { GlassRefraction } from '../components/GlassRefraction';
import { usesSessionLists } from '../lib/nativePlatform';
import { usePhoneLayout, isDesktopLayout } from '../hooks/usePhoneLayout';
import { SetlistsTab } from './library/SetlistsTab';
import { VideosTab } from './library/VideosTab';

type Tab = 'songs' | 'sets' | 'videos';

const tabs: { id: Tab; label: string; shortLabel: string; icon: ElementType }[] = [
  { id: 'videos', label: 'Videos', shortLabel: 'Videos', icon: Video },
  { id: 'songs', label: 'Songs', shortLabel: 'Songs', icon: BookOpen },
  { id: 'sets', label: 'Sets', shortLabel: 'Sets', icon: ListChecks },
];

export function Library() {
  const phone = usePhoneLayout();
  const reduceMotion = useReducedMotion();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const tab: Tab = requestedTab === 'songs' ? 'songs' : requestedTab === 'sets' ? 'sets' : 'videos';
  const setTab = (next: Tab) => setSearchParams(current => {
    const params = new URLSearchParams(current);
    params.set('tab', next);
    return params;
  });
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    songs: null,
    sets: null,
    videos: null,
  });

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentTab: Tab) => {
    const currentIndex = tabs.findIndex(item => item.id === currentTab);
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex === null) return;

    event.preventDefault();
    const nextTab = tabs[nextIndex].id;
    setTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div className="page-container page-bottom-pad overflow-x-clip">
      <div className={`mx-auto max-w-2xl ${phone ? 'space-y-3' : 'space-y-5'} px-4 pt-3 sm:max-w-3xl sm:px-6 sm:pt-3 lg:max-w-5xl lg:px-8 lg:pt-4 xl:max-w-7xl 2xl:max-w-[1680px]`}>
        <h1 className="sr-only">Library</h1>

        {/* ── Toolbar ────────────────────────────────── */}
        <div className="library-switcher" role="tablist" aria-label="Library views">
          {!phone && <GlassRefraction />}
          <motion.span
            className="library-selection"
            aria-hidden="true"
            initial={false}
            style={{ width: `calc((100% - ${phone ? 6 : 10}px) / ${tabs.length})` }}
            animate={{ x: (tabs.findIndex(item => item.id === tab) * 100) + '%' }}
            transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 480, damping: 27, mass: 0.82 }}
          />
          {tabs.map(t => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                ref={element => {
                  tabRefs.current[t.id] = element;
                }}
                type="button"
                id={`library-tab-${t.id}`}
                role="tab"
                aria-selected={active}
                aria-controls="library-panel"
                tabIndex={active ? 0 : -1}
                onClick={() => setTab(t.id)}
                onKeyDown={event => handleTabKeyDown(event, t.id)}
                className="relative flex min-h-11 items-center justify-center gap-2 px-2 py-2.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                {!phone && <t.icon className={`h-4 w-4 transition-colors ${active ? 'text-emerald-700 dark:text-emerald-300' : ''}`} />}
                <span className={phone ? 'text-sm font-semibold leading-none' : 'text-[12px] font-black leading-none'}>{t.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* ── Tab Content ──────────────────────────────── */}
        <motion.div
          key={usesSessionLists() && tab !== 'videos' ? 'song-library' : tab}
          id="library-panel"
          role="tabpanel"
          aria-labelledby={`library-tab-${tab}`}
          tabIndex={0}
          initial={isDesktopLayout() ? false : phone ? (reduceMotion ? false : { opacity: 0 }) : { opacity: 0, y: 8, filter: 'blur(3px)' }}
          animate={isDesktopLayout() ? undefined : phone ? { opacity: 1 } : { opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: phone ? 0.16 : 0.3, ease: [0.16, 1, 0.3, 1] }}
        >
          {tab !== 'videos' && <SetlistsTab fixedView={tab === 'songs' ? 'songs' : 'setlists'} />}
          {tab === 'videos' && <VideosTab />}
        </motion.div>

      </div>
    </div>
  );
}

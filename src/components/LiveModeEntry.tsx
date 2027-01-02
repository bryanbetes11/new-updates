import { useId } from 'react';
import { ArrowRight, Music } from 'lucide-react';

interface LiveModeEntryProps {
  onOpen: () => void;
  className?: string;
}

export function LiveModeEntry({ onOpen, className = '' }: LiveModeEntryProps) {
  const descriptionId = useId();
  return (
    <button type="button" aria-haspopup="dialog" aria-label="Open Live Mode"
      aria-describedby={descriptionId} onClick={onOpen}
      className={`group flex min-h-14 min-w-0 items-center gap-3 rounded-2xl bg-emerald-700 px-3 py-2.5 text-left text-white transition hover:bg-emerald-800 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 active:scale-[0.98] dark:bg-emerald-400 dark:text-emerald-950 dark:hover:bg-emerald-300 ${className}`}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/15 dark:bg-emerald-950/10">
        <Music aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-black">Open Live Mode</span>
        <span id={descriptionId} className="block text-xs font-medium leading-4">
          Follow lyrics and chords, song by song.
        </span>
      </span>
      <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
    </button>
  );
}

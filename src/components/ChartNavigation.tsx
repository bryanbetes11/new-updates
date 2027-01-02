import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ChartNavigationProps {
  disabled: boolean;
  currentLabel: string;
  currentTitle: string;
  nextSongTitle?: string;
  nextKey?: string | null;
  canGoPrevious: boolean;
  canGoNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

export function ChartNavigation({
  disabled, currentLabel, currentTitle, nextSongTitle, nextKey,
  canGoPrevious, canGoNext, onPrevious, onNext,
}: ChartNavigationProps) {
  const button = 'inline-flex h-11 shrink-0 items-center justify-center gap-1 rounded-xl px-3 text-sm font-bold transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 sm:px-5';
  return (
    <nav aria-label="Setlist navigation" className="service-mode-chart-footer flex items-center gap-3 border-t border-black/10 bg-white px-3 py-2 dark:border-white/10 dark:bg-[#111412] sm:gap-5 sm:px-5"
      style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}>
      <button type="button" onClick={onPrevious} disabled={disabled || !canGoPrevious}
        aria-label="Previous song" aria-keyshortcuts="ArrowLeft" title="Previous song (←)"
        className={`${button} bg-gray-100 text-gray-800 dark:bg-white/10 dark:text-white`}>
        <ChevronLeft className="h-5 w-5" />
        <span className="hidden sm:inline">Previous</span>
      </button>
      <div className="min-w-0 flex-1 text-center" aria-live="polite" aria-atomic="true">
        <span className="sr-only">{currentTitle}, </span>
        <p className="text-xs font-semibold text-gray-600 dark:text-white/65">{currentLabel}{canGoNext && ' · Up next'}</p>
        <div className="flex items-center justify-center gap-1.5 text-sm font-bold text-gray-900 dark:text-white">
          <span className="truncate">{canGoNext ? nextSongTitle || 'Untitled song' : 'End of setlist'}</span>
          {canGoNext && nextKey && <span className="shrink-0 rounded-md bg-amber-100 px-1.5 text-xs font-bold text-amber-900 dark:bg-amber-400/15 dark:text-amber-200"><span className="sr-only">Key </span>{nextKey}</span>}
        </div>
      </div>
      <button type="button" onClick={onNext} disabled={disabled || !canGoNext}
        aria-label="Next song" aria-keyshortcuts="ArrowRight" title="Next song (→)"
        className={`${button} bg-emerald-700 text-white dark:bg-emerald-400 dark:text-emerald-950`}>
        Next <ChevronRight className="h-5 w-5" />
      </button>
    </nav>
  );
}

import { liveSongSwipe, swipeIntent } from '../src/lib/liveSongSwipe';

function check(dx: number, dy: number, velocity: number, width: number, expected: number) {
  const actual = liveSongSwipe(dx, dy, velocity, width);
  if (actual !== expected) throw new Error(`Swipe ${dx},${dy} at ${velocity} on ${width}px: expected ${expected}, got ${actual}`);
}

check(-76, 20, 0, 430, 1); // slow pull to the left
check(76, -10, 0, 430, -1);
check(-39, 2, -620, 430, 1); // short flick
check(36, 8, 700, 1024, -1);
check(14, 0, 1500, 430, 0); // fast wobble
check(-42, 0, 780, 390, 0); // reversed flick
check(80, 120, 900, 390, 0); // scrolling
check(-96, 88, -750, 390, 0); // diagonal
check(-39, 0, -50, 320, 0);
check(-43, 1, 0, 320, 1);
check(50, -28, 0, 430, -1); // short right swipe at a thumb angle
check(-50, 32, -70, 430, 1);
check(29, 3, 375, 430, -1); // compact flicks in both directions
check(-29, 3, -375, 430, 1);
check(25, 1, 800, 430, 0); // even a fast tap must travel far enough
check(44, 6, -600, 430, 0);
check(64, 5, 0, 1024, -1);
check(-60, 55, -800, 430, 0);
if (swipeIntent(9, 10) !== 'pending' || swipeIntent(18, 10) !== 'horizontal') throw new Error('Allow a slightly diagonal start');
if (swipeIntent(6, 19) !== 'scroll' || swipeIntent(30, 29) !== 'scroll') throw new Error('Leave vertical and ambiguous drags to the chart');
check(108, 12, 0, 1440, -1); // capped tablet/desktop threshold

// Give a thumb a few pixels to settle before deciding between scrolling and paging.
export function swipeIntent(dx: number, dy: number) {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  if (Math.max(x, y) < 9) return 'pending';
  if (x >= y * 1.25) return 'horizontal';
  if (y >= x * 1.25 || Math.max(x, y) >= 22) return 'scroll';
  return 'pending';
}

// A slow pull and a short, deliberate flick both turn one page.
export function liveSongSwipe(dx: number, dy: number, velocityX: number, width: number): -1 | 0 | 1 {
  if (swipeIntent(dx, dy) !== 'horizontal') return 0;
  const distance = Math.abs(dx);
  const threshold = Math.min(64, Math.max(42, width * 0.115));
  const forwardSpeed = velocityX * Math.sign(dx);
  const flick = distance >= 26 && forwardSpeed >= 360;
  if (!flick && distance < threshold) return 0;
  return dx < 0 ? 1 : -1;
}

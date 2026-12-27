import { useDesktopLayout } from '../hooks/usePhoneLayout';
import { useEffect, useId, useRef } from 'react';

// Convex fourth-power profile, following https://kube.io/blog/liquid-glass-css-svg/.
// Trace one cross-section through the bevel using Snell's law. Every rounded
// edge shares it, so the drag animation never needs to trace individual rays.
const bevel = 15;
const glassDepth = 7;
const indexOfRefraction = 1.5;
const samples = 256;
const displacement = Float32Array.from({ length: samples + 1 }, (_, i) => {
  const u = 1 - i / samples;
  const height = (1 - u ** 4) ** 0.25;
  const incidence = Math.atan2(u ** 3, height ** 3);
  const transmitted = Math.asin(Math.sin(incidence) / indexOfRefraction);
  return (glassDepth + bevel * height) * Math.tan(incidence - transmitted);
});
const peak = Math.max(...displacement);
// feDisplacementMap samples scale * (channel / 255 - 0.5) CSS pixels.
const filterScale = peak * 255 / 127;

// Encode the inward normal of the rounded rim in R/G. A neutral centre leaves
// the content behind labels still. The map only changes when the capsule resizes.
function rimMap(surfaceWidth: number, surfaceHeight: number, padding: number, cornerRadius?: number) {
  // The map describes the edge, not the content. Bound the work for tall
  // forms and large desktop dialogs, then let feImage fit the surface.
  const scale = Math.min(1, 480 / Math.max(surfaceWidth, surfaceHeight));
  const width = Math.max(1, Math.round(surfaceWidth * scale));
  const height = Math.max(1, Math.round(surfaceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // The pixels are generated on the CPU and immediately encoded. Keep this
  // canvas off the GPU so readback cannot block the opening spring.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const pixels = ctx.createImageData(width, height);
  const pad = padding * scale;
  const radius = Math.min(width / 2 - pad, height / 2 - pad, (cornerRadius ?? Infinity) * scale);
  const inset = (v: number, size: number) =>
    v - Math.max(radius + pad, Math.min(size - radius - pad, v));

  for (let y = 0, i = 0; y < height; y++) {
    const dy = inset(y + 0.5, height);
    for (let x = 0; x < width; x++, i += 4) {
      const dx = inset(x + 0.5, width);
      const distance = Math.hypot(dx, dy);
      const depth = Math.max(0, (radius - distance) / (bevel * scale));
      const shift = depth < 1 ? displacement[Math.round(depth * samples)] : 0;
      const strength = 127 * shift / (peak * Math.max(1, distance));
      pixels.data[i] = 128 - dx * strength;
      pixels.data[i + 1] = 128 - dy * strength;
      pixels.data[i + 2] = 128;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

// Progressive enhancement for a single floating surface. SVG is applied to
// its backdrop, never to the controls or the whole page.
export function GlassRefraction({
  settleMs = 0,
  padding = 0,
  cornerRadius,
}: { settleMs?: number; padding?: number; cornerRadius?: number }) {
  const desktop = useDesktopLayout();
  const id = 'rim-' + useId().replace(/[^a-z0-9]/gi, '');
  const image = useRef<SVGFEImageElement>(null);

  useEffect(() => {
    if (desktop) return;
    const layer = image.current;
    const surface = layer?.ownerSVGElement?.parentElement;
    // WebKit and Firefox may parse url() without sampling a live backdrop.
    if (!layer || !surface || !/Chrom(e|ium)\//.test(navigator.userAgent)
        || !window.ResizeObserver || !CSS.supports('backdrop-filter', 'url(#rim)')) return;

    const opaque = matchMedia(
      '(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)',
    );
    let revision = 0;
    function reset() {
      revision++;
      surface?.style.removeProperty('--ss-refraction');
      layer?.removeAttribute('href');
    }
    const updateMap = () => {
      const width = surface.offsetWidth;
      const height = surface.offsetHeight;
      if (opaque.matches || !width || !height) return reset();
      const canvas = rimMap(width, height, padding, cornerRadius);
      if (!canvas) return reset();
      // Encode asynchronously. A resize or unmount can supersede this map.
      const version = ++revision;
      canvas.toBlob(blob => {
        if (version !== revision) return;
        if (!blob) return reset();
        const reader = new FileReader();
        reader.onload = () => {
          if (version !== revision || typeof reader.result !== 'string') return;
          layer.setAttribute('href', reader.result);
          surface.style.setProperty('--ss-refraction', 'url(#' + id + ')');
        };
        reader.readAsDataURL(blob);
      });
    };
    // Wait until the expanding field settles before generating its map.
    let pending: number | undefined;
    const resize = new ResizeObserver(() => {
      window.clearTimeout(pending);
      if (settleMs) pending = window.setTimeout(updateMap, settleMs);
      else updateMap();
    });
    const refresh = () => {
      window.clearTimeout(pending);
      resize.disconnect();
      if (opaque.matches) reset();
      else resize.observe(surface, { box: 'border-box' });
    };
    refresh();
    opaque.addEventListener('change', refresh);
    return () => {
      opaque.removeEventListener('change', refresh);
      window.clearTimeout(pending);
      resize.disconnect();
      reset();
    };
  }, [desktop, id, settleMs, padding, cornerRadius]);

  return (
    <svg aria-hidden="true" focusable="false" width="0" height="0"
      style={{ position: 'absolute', pointerEvents: 'none' }}>
      <defs>
        <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feImage ref={image} width="100%" height="100%" preserveAspectRatio="none" result="rim" />
          <feDisplacementMap in="SourceGraphic" in2="rim" scale={filterScale}
            xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}

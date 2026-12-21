import { GlassRefraction } from "./GlassRefraction";
import { motion, useTransform, type MotionValue } from 'framer-motion';

export interface BarGeometry {
  width: number;
  height: number;
  searchX: number;
  firstX: number;
  step: number;
}

// Draw the glass behind the buttons so its outline can move independently of
// hit testing. All coordinates are local to the bar, with room for the spring.
const inset = 10;
function outline(box: BarGeometry, index: number, lift: number, join: number) {
  const r = box.height / 2;
  const mid = r + inset;
  const start = r + inset;
  const end = box.width - r + inset;
  const finger = inset + box.firstX + index * box.step;
  const crest = Math.max(start, Math.min(end, finger));
  const bump = 5 * lift;
  const left = bump * Math.max(0, 1 - Math.abs(crest - start) / 72);
  const right = bump * Math.max(0, 1 - Math.abs(end - crest) / 72);
  const bubble = box.searchX + inset - 5 * join;
  const radius = r + right;
  const sr = r + 2 * join;
  const top = mid - r;
  const bottom = mid + r;
  const reach = Math.min(58, (crest - start) * 0.52);
  const tail = Math.min(58, (end - crest) * 0.52);
  const barTop = `M ${start} ${top-left}
    C ${crest-reach} ${top-left} ${crest-reach} ${top-bump} ${crest} ${top-bump}
    C ${crest+tail} ${top-bump} ${crest+tail} ${top-right} ${end} ${top-right}`;
  const barBottom = `C ${crest+tail} ${bottom+right} ${crest+tail} ${bottom+bump} ${crest} ${bottom+bump}
    C ${crest-reach} ${bottom+bump} ${crest-reach} ${bottom+left} ${start} ${bottom+left}
    A ${r+left} ${r+left} 0 0 1 ${start} ${top-left} Z`;
  if (join < 0.01) {
    return `${barTop} A ${radius} ${radius} 0 0 1 ${end} ${bottom+right} ${barBottom}
      M ${bubble} ${mid-sr} a ${sr} ${sr} 0 1 1 0 ${2*sr} a ${sr} ${sr} 0 1 1 0 ${-2*sr} Z`;
  }

  // Connect the two circular ends along their tangents. As the gap closes,
  // the narrow neck widens into a single continuous contour.
  // Leave both shoulders visible even at the widest point of the bridge.
  const angle = (1 + (1 - join) ** 2) * Math.PI / 4;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const x1 = end + radius * sin, x2 = bubble - sr * sin;
  const y1 = radius * cos, y2 = sr * cos;
  const handle = Math.min(Math.max(0, x2 - x1) * 0.42 / cos, y2 * 0.82);
  const dx = handle * cos, dy = handle * sin;
  return `${barTop}
    A ${radius} ${radius} 0 0 1 ${x1} ${mid-y1}
    C ${x1+dx} ${mid-y1+dy} ${x2-dx} ${mid-y2+dy} ${x2} ${mid-y2}
    A ${sr} ${sr} 0 1 1 ${x2} ${mid+y2}
    C ${x2-dx} ${mid+y2-dy} ${x1+dx} ${mid+y1-dy} ${x1} ${mid+y1}
    A ${radius} ${radius} 0 0 1 ${end} ${bottom+right} ${barBottom}`;
}

interface Props {
  contourId: string;
  box: BarGeometry;
  position: MotionValue<number>;
  lift: MotionValue<number>;
  join: MotionValue<number>;
}

export function FluidBarBackdrop({ contourId, box, position, lift, join }: Props) {
  const path = useTransform(() => outline(box, position.get(), lift.get(), join.get()));
  const clipPath = useTransform(path, d => 'path("' + d.replace(/\s+/g, ' ') + '")');
  const width = box.searchX + box.height / 2 + 2 * inset;
  return (
    <div className="fluid-backdrop" aria-hidden="true"
      style={{ width, marginLeft: -width / 2, top: -inset, bottom: -inset }}>
      <motion.div className="fluid-glass" style={{ clipPath }}>
        <GlassRefraction padding={inset} />
      </motion.div>
      <svg width="100%" height="100%" overflow="visible">
        <defs>
          <clipPath id={contourId} clipPathUnits="userSpaceOnUse">
            <motion.path d={path} transform={`translate(${-inset} ${-inset})`} />
          </clipPath>
        </defs>
        <motion.path d={path} fill="none" stroke="currentColor" />
      </svg>
    </div>
  );
}

import { parseChordPro, type ChordProLine } from './chordPro';

type Section = { key: string; label: string; lines: ChordProLine[] };

function normalizeSectionKey(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'song';
}

export function splitChartSections(lines: ChordProLine[]) {
  const sections: Section[] = [];
  const counts: Record<string, number> = {};
  let current: Section | null = null;
  let pendingBlankCount = 0;

  const startSection = (label: string) => {
    const baseKey = normalizeSectionKey(label);
    counts[baseKey] = (counts[baseKey] || 0) + 1;
    current = {
      key: `${baseKey}-${counts[baseKey]}`,
      label,
      lines: [],
    };
    sections.push(current);
  };

  lines.forEach(line => {
    if (line.type === 'blank') {
      pendingBlankCount += 1;
      return;
    }

    if (line.type === 'section') {
      if (current && pendingBlankCount > 1) {
        Array.from({ length: pendingBlankCount - 1 }).forEach(() => current?.lines.push({ type: 'blank' }));
      }
      pendingBlankCount = 0;
      startSection(line.section || 'Section');
      return;
    }

    if (!current) startSection('Song');
    const activeSection = current;
    if (!activeSection) return;
    Array.from({ length: pendingBlankCount }).forEach(() => activeSection.lines.push({ type: 'blank' }));
    pendingBlankCount = 0;
    activeSection.lines.push(line);
  });

  return sections;
}

function getSectionOrderPrefix(label: string) {
  const normalized = label.toLowerCase();
  if (normalized.includes('pre') && normalized.includes('chorus')) return 'PC';
  if (normalized.includes('intro')) return 'I';
  if (normalized.includes('interlude')) return 'I';
  if (normalized.includes('verse')) return 'V';
  if (normalized.includes('chorus')) return 'C';
  if (normalized.includes('bridge')) return 'B';
  if (normalized.includes('tag')) return 'T';
  if (normalized.includes('outro')) return 'O';
  if (normalized.includes('ending')) return 'E';
  return (label.match(/[a-z0-9]/i)?.[0] || 'S').toUpperCase();
}

export function buildSectionOrderLookups<T extends Section>(sections: T[]) {
  const counts: Record<string, number> = {};
  const byCode = new Map<string, T>();
  const codesByKey = new Map<string, string>();

  sections.forEach(section => {
    const prefix = getSectionOrderPrefix(section.label);
    counts[prefix] = (counts[prefix] || 0) + 1;
    const code = `${prefix}${counts[prefix]}`;
    byCode.set(code, section);
    codesByKey.set(section.key, code);
  });

  return { byCode, codesByKey };
}

// Match the section codes the chart viewer uses, including duplicate sections.
export function chartOrder(chart: string | null | undefined, custom: string[] | null | undefined) {
  const order = custom?.map(token => token.trim().toUpperCase()).filter(Boolean) || [];
  if (!chart?.trim()) return order;
  const sections = splitChartSections(parseChordPro(chart));
  if (!sections.length || (sections.length === 1 && sections[0].label === 'Song')) return order;
  const { byCode } = buildSectionOrderLookups(sections);
  const arranged = order.filter(code => byCode.has(code));
  return arranged.length ? arranged : [...byCode.keys()];
}

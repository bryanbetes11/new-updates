type PreviewSource = {
  content: string;
  content_blocks?: { type: 'text' | 'image'; content: string }[];
};

export function getAnnouncementPreview(a: PreviewSource) {
  const blocks = a.content_blocks;
  const text = blocks && blocks.length > 0 ? blocks.find(b => b.type === 'text')?.content || '' : a.content || '';
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-+])\s+/gm, '')
    .replace(/\\([\\`*_[\]{}()#+\-.!>])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

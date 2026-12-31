export const escapeText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&');
export const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const encoder = new TextEncoder();

// Fold long UTF-8 lines at 75 octets, including the continuation space.
export function foldLine(line: string) {
  let bytes = 0;
  let output = '';
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    bytes += size;
    output += character;
  }
  return output;
}

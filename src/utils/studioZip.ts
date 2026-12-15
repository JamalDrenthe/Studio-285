const MiB = 1024 * 1024;
const MAX_ARCHIVE = 900 * MiB;
const WAV_MAX = 64 * MiB;
const MIDI_MAX = 2 * MiB;
const MAX_TOTAL = 552 * MiB;
const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;
const decoder = new TextDecoder('utf-8');

export type StudioZipEntry = {
  name: string; kind: 'wav' | 'midi'; size: number; read: () => Promise<File>;
};
const view = async (archive: Blob, a: number, b: number) =>
  new DataView(await archive.slice(a, b).arrayBuffer());

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = (i >>> 1) ^ ((i & 1) ? 0xedb88320 : 0);
  return i >>> 0;
});
function verifyCrc(data: Uint8Array, expected: number) {
  let crc = ~0;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  if ((~crc >>> 0) !== expected) throw Error('A file in the ZIP failed its CRC check.');
}
async function inflate(blob: Blob, size: number) {
  const codec = new DecompressionStream('deflate-raw' as CompressionFormat);
  const reader = blob.stream().pipeThrough(codec).getReader();
  const result = new Uint8Array(size);
  let length = 0;
  try {
    for (;;) {
      const row = await reader.read();
      if (row.done) break;
      if (length + row.value.length > size) throw Error('A ZIP entry exceeds its declared size.');
      result.set(row.value, length);
      length += row.value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (length !== size) throw Error('A ZIP entry ended before its declared size.');
  return result;
}

export async function inspectStudioZip(archive: Blob): Promise<StudioZipEntry[]> {
  if (archive.size < 22 || archive.size > MAX_ARCHIVE) throw Error('Choose a standard ZIP up to 900 MiB.');
  const tailOffset = Math.max(0, archive.size - 65557);
  const tail = await view(archive, tailOffset, archive.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && (tail.getUint32(end, true) !== EOCD || end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)) end--;
  if (end < 0 || tail.getUint32(end + 4, true) !== 0) throw Error('Invalid or split ZIP archive.');
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (!count || count > 2048 || count !== tail.getUint16(end + 8, true) ||
    length > 2 * MiB || offset + length !== tailOffset + end) throw Error('Unsupported ZIP64 or invalid ZIP directory.');
  const dir = await view(archive, offset, offset + length);
  const entries: StudioZipEntry[] = [];
  let at = 0, total = 0;
  const paths = new Set<string>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > length || dir.getUint32(at, true) !== CENTRAL) throw Error('Invalid ZIP entry.');
    const flags = dir.getUint16(at + 8, true), method = dir.getUint16(at + 10, true);
    const crc = dir.getUint32(at + 16, true), packed = dir.getUint32(at + 20, true), size = dir.getUint32(at + 24, true);
    const names = dir.getUint16(at + 28, true), extras = dir.getUint16(at + 30, true), comments = dir.getUint16(at + 32, true);
    const disk = dir.getUint16(at + 34, true), local = dir.getUint32(at + 42, true);
    if (at + 46 + names + extras + comments > length) throw Error('Truncated ZIP directory.');
    const path = decoder.decode(new Uint8Array(dir.buffer, at + 46, names)).replaceAll('\\', '/');
    at += 46 + names + extras + comments;
    const parts = path.split('/');
    const name = parts.at(-1)?.normalize('NFC') ?? '';
    const kind = /\.wav$/i.test(name) ? 'wav' : /\.midi?$/i.test(name) ? 'midi' : null;
    if (!kind || parts.some(p => p === '__MACOSX') || name.startsWith('._')) continue;
    if (paths.has(path) || path.startsWith('/') || /^[a-z]:/i.test(path) || parts.some(p => p === '..') ||
      /[\u0000-\u001f]/.test(name) || name.length > 200) throw Error('Invalid or duplicate audio path in ZIP.');
    paths.add(path);
    if (disk || (flags & 0x41) || ![0, 8].includes(method) || local + 30 + packed > offset || !packed ||
      !size || size > (kind === 'wav' ? WAV_MAX : MIDI_MAX) || (method === 0 && size !== packed))
      throw Error('Unsupported or oversized WAV/MIDI in ZIP.');
    total += size;
    if (total > MAX_TOTAL || entries.length >= 40) throw Error('A ZIP can contain up to 40 WAV/MIDI files and 552 MiB of audio.');
    entries.push({name,kind,size,read:async () => {
      const header = await view(archive, local, local + 30);
      if (header.getUint32(0, true) !== LOCAL || header.getUint16(6, true) !== flags ||
        header.getUint16(8, true) !== method) throw Error('Invalid ZIP file header.');
      const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      if (start + packed > offset) throw Error('Truncated ZIP file.');
      const body = archive.slice(start, start + packed);
      const data = method === 0 ? new Uint8Array(await body.arrayBuffer()) : await inflate(body, size);
      verifyCrc(data, crc);
      return new File([data], name, { type: kind === 'wav' ? 'audio/wav' : 'audio/midi' });
    }});
  }
  if (!entries.length) throw Error('No WAV or MIDI files found in the ZIP.');
  return entries;
}

const stemBuckets = [
  /backing|dubbel|doubles|adlibs|ad.libs|harmon/, /lead.vocal|vocal|vox|stem.*voice|zang/,
  /drums?|kick|snare/, /bass|subbas/, /percussion|perc|shaker|hi.hat/,
  /keyboard|piano|keys|organ/, /guitar|gitaar/, /synth|pad|lead/, /brass|trumpet|horn/,
  /strings?|violin|cello/, /fx|riser|impact/,
];
export const stemName = (name: string) => name.replace(/\.(wav|midi?)$/i, '').replace(/^\d+\s*[-_. ]+/, '').trim();
const stemRank = (name: string) => {
  const rank = stemBuckets.findIndex(re => re.test(stemName(name).toLowerCase()));
  return rank === 1 ? 0 : rank === 0 ? 1 : rank < 0 ? 99 : rank;
};
export function studioStemOrder(a: StudioZipEntry, b: StudioZipEntry): number {
  return stemRank(a.name) - stemRank(b.name) || a.name.localeCompare(b.name, undefined, { numeric: true });
}

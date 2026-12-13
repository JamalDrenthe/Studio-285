export type SpliceSample = {
  file: File; path: string; pack: string; kind: 'Loop' | 'One shot' | 'Unspecified';
  bpm: number | null; key: string | null; searchText: string;
};

const supported = /\.(wav|mp3|flac|aif|aiff|ogg|opus|m4a|aac|webm)$/i;

export function indexSpliceSamples(files: readonly File[]): SpliceSample[] {
  const unique = new Map<string, SpliceSample>();
  for (const file of files) {
    if (!supported.test(file.name) || file.size === 0) continue;
    const path = file.webkitRelativePath || file.name;
    if (unique.has(path)) continue;
    const parts = path.split('/');
    const folders = parts.slice(1, -1).filter(x=> !/^(?:sounds|samples|packs|splice)$/i.test(x));
    const pack = folders[0] ?? 'Loose samples';
    const words = parts.slice(1).join(' ').replace(/[_.-]/g,' ');
    const kind = /\bone\s*shot\b/i.test(words) ? 'One shot' : /\bloops?\b/i.test(words) ? 'Loop' : 'Unspecified';
    const bpmMatch = words.match(/\b(\d{2,3})\s*bpm\b/i);
    const bpmValue = bpmMatch ? Number(bpmMatch[1]) : 0;
    const bpm = bpmValue >= 30 && bpmValue <= 300 ? bpmValue : null;
    const keyMatch = words.match(/\b([A-G][#b]?)\s*(major|minor|maj|min)\b/i);
    const key = keyMatch ? `${keyMatch[1][0].toUpperCase()}${keyMatch[1].slice(1)} ${keyMatch[2].toLowerCase().startsWith('maj') ? 'major' : 'minor'}` : null;
    unique.set(path, {file,path,pack,kind,bpm,key,searchText:[path,words,kind,bpm,key].join(' ').toLowerCase()});
  }
  return [...unique.values()].sort((a,b)=>a.pack.localeCompare(b.pack,undefined,{numeric:true}) || a.file.name.localeCompare(b.file.name,undefined,{numeric:true}) || a.path.localeCompare(b.path));
}

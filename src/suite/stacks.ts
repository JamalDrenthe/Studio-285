export type Stack = {
  id: string;
  name: string;
  kind: 'folder' | 'sum';
  members: string[];
  db: number;
  mute: boolean;
};
export function validStacks(stacks: Stack[]) {
  if (!Array.isArray(stacks) || stacks.length > 48) return false;
  const ids = new Set<string>(),
    members = new Set<string>();
  for (const s of stacks) {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !s.id ||
      s.id.length > 128 ||
      ids.has(s.id) ||
      typeof s.name !== 'string' ||
      !s.name.trim() ||
      s.name.length > 64 ||
      !['folder', 'sum'].includes(s.kind) ||
      typeof s.mute !== 'boolean' ||
      !Number.isFinite(s.db) ||
      s.db < -60 ||
      s.db > 10 ||
      !Array.isArray(s.members) ||
      !s.members.length ||
      s.members.length > 48
    )
      return false;
    ids.add(s.id);
    for (const id of s.members) {
      if (typeof id !== 'string' || !id || id.length > 128 || members.has(id)) return false;
      members.add(id);
    }
  }
  return true;
}

// One shared subgroup per existing destination keeps Vocal and Music returns independent.
export class StackRouter {
  private groups = new Map<AudioNode, Map<string, GainNode>>();
  private edges = new Map<AudioNode, AudioNode>();
  route(source: AudioNode, destination: AudioNode, key: string, stacks: Stack[] = []) {
    const stack = stacks.find((s) => s.kind === 'sum' && s.members.includes(key));
    let output = destination;
    if (stack) {
      let group = this.groups.get(destination);
      if (!group) {
        group = new Map();
        this.groups.set(destination, group);
      }
      let bus = group.get(stack.id);
      const value = stack.mute ? 0 : 10 ** (stack.db / 20);
      if (!bus) {
        bus = source.context.createGain();
        bus.gain.value = value;
        bus.connect(destination);
        group.set(stack.id, bus);
      } else if (bus.gain.value !== value) {
        bus.gain.setTargetAtTime(value, source.context.currentTime, 0.008);
      }
      output = bus;
    }
    const prev = this.edges.get(source);
    if (prev === output) return;
    if (prev) source.disconnect(prev);
    source.connect(output);
    this.edges.set(source, output);
  }
  prune(stacks: Stack[] = []) {
    for (const group of this.groups.values())
      for (const [id, bus] of group)
        if (!stacks.some((s) => s.id === id && s.kind === 'sum')) {
          bus.disconnect();
          group.delete(id);
        }
  }
  close() {
    for (const [source, dest] of this.edges) source.disconnect(dest);
    this.edges.clear();
    this.prune();
    this.groups.clear();
  }
}

import type { VocalAudio } from './audio';
import { captureTake, findFolder } from './takes';
import { checkSession, savePass } from './storage';
import { id, clamp, type CycleRange, type FavoriteMarker, type Session, type Track } from './model';
import type { RecStatus } from './CycleBar';
import { cycleFrames } from './cycle';

interface Run {
  audio: VocalAudio;
  range: CycleRange;
  target: Track;
  shiftMs: number;
  current: () => Session;
  publish: (next: Session, clipId: string, first: boolean) => void;
  show: (v: RecStatus) => void;
  unpersisted: Set<string>;
  stop: () => void;
}

export function startCycleRun(run: Run) {
  const { audio, range, target, shiftMs } = run;
  const existing = findFolder(run.current(), range, target.id);
  const runId = id(),
    folderId = existing?.id ?? id();
  let markers: FavoriteMarker[] = [];
  let saving = Promise.resolve(),
    first = true;
  const status: RecStatus = {
    completed: 0,
    saved: 0,
    finish: false,
    marked: false,
    number: existing?.nextTake ?? 1,
  };
  const show = () => run.show({ ...status });
  show();
  function fail(message: string) {
    if (status.error) return;
    status.error = message;
    show();
    run.stop();
  }
  function take(b: AudioBuffer, partial: boolean) {
    const { take, folder, next } = captureTake(run.current(), target, range, b, {
      shiftMs,
      runId,
      folderId,
      preserve: !!existing,
      partial,
      markers: markers.filter((m) => m.frame < b.length),
      recordedAt: Date.now() - Math.round(b.duration * 1000),
    });
    markers = [];
    run.unpersisted.add(take.asset);
    audio.assets.set(take.asset, b);
    run.publish(next, folder.clipId, first);
    first = false;
    status.marked = false;
    status.number = folder.nextTake;
    if (!partial) status.completed++;
    show();
    saving = saving
      .then(async () => {
        if (status.error) return;
        checkSession(next);
        await savePass(next, take.asset, b);
        run.unpersisted.delete(take.asset);
        if (!partial) status.saved++;
        // Keep the current clip and a small working set, not the entire run, in RAM.
        for (const old of folder.takes.slice(0, -3)) {
          if (!run.unpersisted.has(old.asset) && !run.current().clips.some((c) => c.asset === old.asset))
            audio.assets.delete(old.asset);
        }
        show();
        if (new Blob([JSON.stringify(next)]).size + folder.takes.length * 120 > 4 * 1024 * 1024 - 8192)
          fail('Session size limit · save a new session before continuing');
      })
      .catch(() => fail('Save failed · download the session before closing or free space and retry'));
  }
  return {
    range,
    shiftMs,
    take,
    complete: run.stop,
    folderId,
    finish() {
      status.finish = !status.finish;
      audio.finishPass(status.finish);
      show();
    },
    keep() {
      const rate = audio.ctx!.sampleRate;
      const frame = clamp(
        Math.round((audio.position() - range.start) * rate),
        0,
        cycleFrames(range, rate) - 1,
      );
      markers.push({ frame, at: Date.now(), takeNumber: status.number });
      status.marked = true;
      show();
    },
    async drain() {
      await saving;
      return status;
    },
  };
}

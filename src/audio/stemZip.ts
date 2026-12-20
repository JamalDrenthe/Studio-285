export type StemJob = { name: string; render: () => Promise<Blob> };

// Keep every stem on the same timeline. Never return an incomplete archive.
export async function stemZip(jobs: StemJob[], signal: AbortSignal, progress: (s: string) => void) {
  signal.throwIfAborted();
  if (!jobs.length) throw Error('Select at least one audible source.');
  const { Zip, ZipPassThrough } = await import('fflate');
  const chunks: Blob[] = [];
  let bytes = 0,
    size = 0,
    done = false;
  const archive = new Zip((error, chunk, final) => {
    if (error) throw error;
    chunks.push(new Blob([Uint8Array.from(chunk)]));
    done = final;
  });
  try {
    for (const [index, job] of jobs.entries()) {
      signal.throwIfAborted();
      progress('Stem ' + (index + 1) + ' / ' + jobs.length + ' · ' + job.name);
      signal.throwIfAborted();
      const file = await job.render();
      signal.throwIfAborted();
      if (!index) size = file.size;
      if (file.size !== size) throw Error('Unequal stem durations. Archive stopped.');
      bytes += file.size;
      if (bytes > 300_000_000 || size * jobs.length > 300_000_000)
        throw Error('Stem archive too large. Select fewer sources.');
      const wav = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      const entry = new ZipPassThrough(
        index + 1 + ' ' + job.name.replace(/[^\w .]/g, '_').slice(0, 120) + '.wav',
      );
      archive.add(entry);
      entry.push(wav, true);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    archive.end();
    if (!done) throw Error('Incomplete archive');
    return new Blob(chunks, { type: 'application/zip' });
  } finally {
    archive.terminate();
  }
}

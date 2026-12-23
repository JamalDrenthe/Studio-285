import { StackPanel } from './Stacks';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Session } from '../vocal/model';
import type { VocalAudio } from '../vocal/audio';
import type { Device } from '../suite/spec';
const Booth = lazy(() => import('./Booth'));
export type Vocal = {
  p: Session;
  selected: string;
  edit?: (track:string,d:Device,master:boolean)=>void;
  audio: VocalAudio;
  locked: boolean;
  change: (p: Session) => void;
};
export type Launch = { nodes?: boolean; scene?:number; device?: Device; insertId?:number };
export function Host({ vocal }: { vocal?: Vocal }) {
  const [request, set] = useState<Launch>();
  useEffect(() => {
    const open = (e: Event) => set((e as CustomEvent<Launch>).detail || {});
    window.addEventListener('jd-booth', open);
    return () => window.removeEventListener('jd-booth', open);
  }, []);
  return (
    <>
      <StackPanel vocal={vocal} />
      {request
        ? createPortal(
            <Suspense fallback={<div role="status">Loading Studio Booth…</div>}>
              <Booth request={request} vocal={vocal} close={() => set(undefined)} />
            </Suspense>,
            document.body,
          )
        : null}
    </>
  );
}

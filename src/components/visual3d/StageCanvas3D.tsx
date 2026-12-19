import { useEffect, useRef } from 'react';
import { createSceneController } from './scenes';
import { mountStage3D, type StageHandle } from './stage3d';
import type { SceneProps } from './types';

export default function StageCanvas3D({
  sceneProps,
  reducedMotion,
  onContextLost,
  onContextRestored,
}: {
  sceneProps: SceneProps;
  reducedMotion: boolean;
  onContextLost: () => void;
  onContextRestored?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<StageHandle | null>(null);
  const initialRef = useRef(sceneProps);
  const reducedRef = useRef(reducedMotion);
  const onLostRef = useRef(onContextLost);
  const onRestoredRef = useRef(onContextRestored);

  initialRef.current = sceneProps;
  reducedRef.current = reducedMotion;
  onLostRef.current = onContextLost;
  onRestoredRef.current = onContextRestored;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let stage: StageHandle | null = null;
    try {
      stage = mountStage3D({
        container: el,
        initialProps: initialRef.current,
        reducedMotion: reducedRef.current,
        buildScene: createSceneController,
        onContextLost: () => onLostRef.current(),
        onContextRestored: () => onRestoredRef.current?.(),
      });
      handleRef.current = stage;
    } catch {
      onLostRef.current();
    }
    return () => {
      handleRef.current = null;
      stage?.dispose();
    };
  }, [sceneProps.kind]);

  useEffect(() => {
    handleRef.current?.setProps(sceneProps);
  }, [sceneProps]);

  useEffect(() => {
    handleRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  return <div ref={containerRef} className="jd3d-stage" />;
}

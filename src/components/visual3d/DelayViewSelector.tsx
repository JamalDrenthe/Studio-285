import { useState } from 'react';
import { type DelayVisualStyle } from './types';

export const delayViews: Record<DelayVisualStyle, string> = {
  corridor: 'Echo Corridor',
  waves: 'In Waves',
  fluid: 'Fluid Field',
  spin: 'Echo Spin',
};

export function useDelayVisualStyle(scope: 'vocal' | 'production') {
  const key = `studio285.delay-view.${scope}`;
  const [style, setStyle] = useState<DelayVisualStyle>(() => {
    try {
      const current = localStorage.getItem(key);
      if (current && Object.hasOwn(delayViews, current)) return current as DelayVisualStyle;
    } catch { /* browser-local preference is optional */ }
    return 'corridor';
  });
  return [style, (next: DelayVisualStyle) => {
    setStyle(next);
    try { localStorage.setItem(key, next); } catch { /* keep the choice for this view */ }
  }] as const;
}

export function DelayViewSelector({ value, onChange }: { value: DelayVisualStyle; onChange: (style: DelayVisualStyle) => void }) {
  return (
    <label style={{display:'inline-flex',gap:6,alignItems:'center',maxWidth:'100%',flexWrap:'wrap',color:'#cbd5e1',fontSize:11}}>
      <span>Echo weergave</span>
      <select aria-label="Echo weergave" value={value}
        onChange={event=>onChange(event.currentTarget.value as DelayVisualStyle)}
        style={{background:'#101a28',border:'1px solid #405069',borderRadius:7,color:'#e2e8f0',padding:'5px 8px',maxWidth:'100%'}}>
        {Object.entries(delayViews).map(([id,label])=><option value={id} key={id}>{label}</option>)}
      </select>
    </label>
  );
}

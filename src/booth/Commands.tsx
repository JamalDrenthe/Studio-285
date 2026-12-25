import {chooseWorkspace,dockKey,useWorkspace} from './workspace';
import {catalog} from './catalog.js';
import { useEffect, useRef, useState, type Ref } from 'react';
import { menus, workspaces } from '../i18n/en';
import { canRouteStudioKey } from '../utils/studioShortcuts';
import './commands.css';

export type Action = [
  group: (typeof menus)[number],
  name: string,
  run: () => void,
  key?: string,
  disabled?: string,
];
export function Commands({
  actions,
  name,
  layout,
  mode,
  mixerControls,
}: {
  actions: Action[];
  name: string;
  layout: (index: number) => void;
  mode: 'production'|'vocal';
  mixerControls?: {name:'Mixer'|'Master';run:()=>void;expanded?:boolean;pressed?:boolean;controls?:string;ref?:Ref<HTMLButtonElement>}[];
}) {
  const ref = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [group, select] = useState(''),
    [query, search] = useState('');
  const preset=useWorkspace(s=>s[mode]);
  function switchLayout(index:number){
    chooseWorkspace(mode,index);
    layout(index);
  }
  const key = 'jd.ui.' + mode;
  const [pro, set] = useState(() => {
    try {
      return localStorage.getItem(key) === 'pro';
    } catch {
      return false;
    }
  });
  const toggle = () => {
    set(!pro);
    try {
      localStorage.setItem(key, pro ? 'simple' : 'pro');
    } catch {}
  };
  const open = (g = '') => {
    select(g);
    search('');
    ref.current!.showModal();
    input.current?.focus();
  };
  const booth = (nodes: boolean) => window.dispatchEvent(new CustomEvent('jd-booth', { detail: { nodes } }));
  const entries: Action[] = [
    ...actions,
    [
      'Window',
      'Reset panel positions',
      () => {
        for (const panel of mode==='vocal'?['Vocal racks']:['Browser','Inspector']) {
          try {
            localStorage.removeItem(dockKey(panel,preset));
          } catch {}
        }
        window.dispatchEvent(new Event('jd-reset-docks'));
      },
    ],
    ['Track', 'Track stacks', () => window.dispatchEvent(new Event('jd-stacks'))],
    ['Mix', 'Studio Booth', () => booth(false)],
    ['Mix', 'Node Matrix', () => booth(true)],
    ['View', pro ? 'Switch to Simple' : 'Switch to Pro', toggle],
    ...workspaces.map((w, i): Action => ['Window', w + ' workspace', () => switchLayout(i)]),
    ['Help', 'Keyboard shortcuts', () => open('Shortcuts')],
    ['Help', 'Command palette', () => open(), 'Mod K'],
  ];
  const current = useRef(entries);
  current.current = entries;
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if (
        !canRouteStudioKey(e) ||
        e.altKey ||
        e.shiftKey ||
        e.repeat ||
        document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')
      )
        return;
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyK') {
          e.preventDefault();
          open();
        }
        return;
      }
      if (!/^Key[A-Z]$/.test(e.code)) return;
      const match = current.current.find((a) => a[3] === e.code.slice(3));
      if (match && match[3] !== 'S' && !match[4]) {
        e.preventDefault();
        match[2]();
      }
    }
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
  const results = entries.filter(([g, n, , ,]) =>
    query
      ? (g + ' ' + n).toLowerCase().includes(query.toLowerCase())
      : group==='Workspace'?n.endsWith(' workspace'):!group || group === g || group === 'Shortcuts',
  );
  if(query.trim()){
    const needle=query.trim().toLowerCase();
    catalog.forEach((s,i)=>{
      const label=s.name+(i===48?' · Cymatics':i===54?' · Denoise':'');
      if(label.toLowerCase().includes(needle))
        results.push(['Mix',label,()=>window.dispatchEvent(new CustomEvent('jd-booth',{detail:{nodes:true,scene:i}}))]);
    });
  }
  function run(a: Action) {
    if (!a || a[4]) return;
    ref.current!.close();
    a[2]();
  }
  return (
    <div className="jd-command">
      <button className="jd-compact-menu" onClick={() => open()}>
        ☰ Menu
      </button>
      {menus
        .filter((g) => pro || ['File', 'Edit', 'View', 'Help'].includes(g))
        .map((g) => (
          <button className={"jd-wide-menu"+(g==='Help'?' jd-help-menu':'')} key={g} onClick={() => open(g)}>
            {g}
          </button>
        ))}
      {mixerControls?.map(c=><button type="button" className="jd-mixer-menu" key={c.name} ref={c.ref}
        aria-expanded={c.expanded} aria-pressed={c.pressed} aria-controls={c.controls} onClick={c.run}>{c.name}</button>)}
      <span>{name}</span>
      <button className="jd-workspace" aria-label="Workspace" title={workspaces[preset]} onClick={()=>open('Workspace')}>
        {workspaces[preset]} ▾
      </button>
      <button aria-label="Command palette" onClick={() => open()}>
        ⌘ K
      </button>
      <button onClick={toggle} aria-pressed={pro}>
        {pro ? 'Pro' : 'Simple'}
      </button>
      <dialog
        ref={ref}
        aria-label="Studio commands"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const controls = Array.from(
              ref.current!.querySelectorAll<HTMLElement>('input,button:not(:disabled)'),
            );
            controls[
              (controls.indexOf(document.activeElement as HTMLElement) +
                controls.length +
                (e.key === 'ArrowDown' ? 1 : -1)) %
                controls.length
            ]?.focus();
          }
        }}
      >
        <div>
          <strong>{group || 'Studio commands'}</strong>
          <button onClick={() => ref.current!.close()}>Close ×</button>
        </div>
        <input
          ref={input}
          type="search"
          aria-label="Find a command"
          placeholder="Search all commands"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              run(results[0]);
            }
          }}
        />
        {results
          .filter((a) => group !== 'Shortcuts' || a[3] || query)
          .map((a) => (
            <button key={a[0] + a[1]} disabled={!!a[4]} onClick={() => run(a)}>
              <small>{a[0]}</small>
              {a[1]}
              <kbd>
                {a[4] || a[3]?.replace('Mod', /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl')}
              </kbd>
            </button>
          ))}
        {!results.length && <p>No matching commands</p>}
      </dialog>
    </div>
  );
}

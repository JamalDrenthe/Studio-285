import {useState} from 'react';
import {UserRound} from 'lucide-react';

// The account centre is hosted by the separate Studio-285-Hub build on
// this exact origin. A new tab preserves the active DAW audio session.
export function StudioAccountCenter({compact=false}:{compact?:boolean}={}) {
  const [blocked,setBlocked]=useState(false);
  function open(){
    // Same-origin session storage is copied into a new tab; then sever
    // the opener reference. Never transfer tokens through a URL.
    const child=window.open('/hub/','_blank');
    if(child){try{child.opener=null;}catch{}setBlocked(false);}
    else setBlocked(true);
  }
  return <>
    <button type="button" aria-label="Account center" title="Account center" onClick={open} className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-cyan-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300"><UserRound size={compact?16:13} aria-hidden="true"/>{!compact&&' Account'}</button>
    {blocked&&<span role="alert">Allow pop-ups to open the Member Hub without closing your studio session.</span>}
  </>;
}

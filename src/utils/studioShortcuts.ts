const textControls='input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="slider"]';
export function canRouteStudioKey(event:KeyboardEvent) {
  if(event.defaultPrevented||event.isComposing||event.key==='Process'||event.getModifierState?.('AltGraph'))return false;
  if (typeof Element!=='undefined'&&event.target instanceof Element) {
    if(event.target.closest(textControls))return false;
    if((event.code==='Space'||event.key==='Enter') && event.target.closest('button,a[href],[role="button"],summary'))return false;
  }
  return true;
}
export function editShortcut(event:Pick<KeyboardEvent,'ctrlKey'|'metaKey'|'shiftKey'|'altKey'|'code'>) {
  if(!(event.ctrlKey||event.metaKey))return null;
  if(event.code==='KeyZ'&&(!event.altKey||!event.shiftKey))return event.shiftKey?'redo':'undo';
  if(event.code==='KeyY'&&!event.altKey&&!event.shiftKey)return 'redo';
  return null;
}

export function readRecordCountIn() {
  try{return localStorage.getItem('studio.recordCountIn')==='1';}catch{return false;}
}
export function writeRecordCountIn(enabled:boolean) {
  try{localStorage.setItem('studio.recordCountIn',enabled?'1':'0');}catch{/* no persistent settings */}
}

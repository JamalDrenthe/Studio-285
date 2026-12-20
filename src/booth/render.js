// Adapted from JamalDrenthe/Studio-285-Visuals @ 160a5c3.
import {groups} from './catalog.js';
import {clamp,lerp,tau,rnd,gauss,soft,normFreq,blue,sigmoid,DSP_NOTES} from './scenes.js';
function createRenderer(canvas){
 const q=canvas.getContext('2d',{alpha:true});
 let W=600,H=400,D=1;
 let lastModel='',lastTime=0;
 let barPeaks=[];
 let camYaw=null,camPitch=null,camZoom=null;
 let expAmt=0;
 let hitTargets=[];
 const round=(n)=>Math.round(n*100)/100;

 function hexRgb(hex){
  const h=hex.replace('#','');
  const full=h.length===3?h.split('').map(c=>c+c).join(''):h.slice(0,6);
  const num=parseInt(full,16);
  return [(num>>16)&255,(num>>8)&255,num&255];
 }
 function rgba(hex,a){
  const [r,g,b]=hexRgb(hex);
  return `rgba(${r},${g},${b},${clamp(a,0,1).toFixed(3)})`;
 }
 function mixHex(hex,target,t){
  const a=hexRgb(hex),b=hexRgb(target);
  const r=Math.round(lerp(a[0],b[0],t)),g=Math.round(lerp(a[1],b[1],t)),bl=Math.round(lerp(a[2],b[2],t));
  return `rgb(${r},${g},${bl})`;
 }

 function resize(){
  const r=canvas.getBoundingClientRect();
  D=Math.min(1.6,devicePixelRatio||1);
  W=Math.max(1,r.width);
  H=Math.max(1,r.height);
  const w=Math.round(W*D),h=Math.round(H*D);
  if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h;}
 }

 function hitTest(px,py){
  let best=null,bestScore=-Infinity;
  for(const t of hitTargets){
   const dist=Math.hypot(px-t.x,py-t.y);
   if(dist<=t.r){
    const score=(t.prio||0)*1000-dist;
    if(score>bestScore){bestScore=score;best=t;}
   }
  }
  return best;
 }

 function computeEnergy(f){
  if(f.type==='paths'&&f.arr.length){
   const l=f.arr[f.arr.length-1];
   let sum=0;for(let i=0;i<=12;i++)sum+=Math.abs(l.fn(i/12));
   return clamp(sum/13,0,1);
  }
  if(f.type==='bars'&&f.arr.length){
   let sum=0;for(const b of f.arr)sum+=b.wet;
   return clamp(sum/f.arr.length,0,1);
  }
  if(f.type==='dial')return clamp(Math.abs(f.amount),0,1);
  if(f.type==='cymatics')return clamp(f.rms??0.55,0,1);
  if(f.type==='chain'&&f.nodes.length){
   let sum=0;for(const n of f.nodes)sum+=n.level;
   return clamp(sum/f.nodes.length,0,1);
  }
  return 0.55;
 }

 function draw(s,f,state,slices){
  const ink=groups[s.group][1],purple='#9a82ff',cyan='#68e8ff',magenta='#e879f9',mint='#7ef7c9',coral='#ff7e8f',grid='#2a4468',muted='#9bb5d6';
  const compact=W<460, is3=state.mode==='3d', is4=state.mode==='4d';
  const t=state.time||0;
  const dt=clamp(Math.abs(t-lastTime),0.008,0.12);
  lastTime=t;
  if(lastModel!==s.model){lastModel=s.model;barPeaks=[];}
  hitTargets=[];

  if(camYaw===null||state.paused){
   camYaw=state.yaw;camPitch=state.pitch;camZoom=state.zoom;
   expAmt=state.explode?1:0;
  }else{
   const ease=1-Math.exp(-dt*14);
   camYaw=lerp(camYaw,state.yaw,ease);
   camPitch=lerp(camPitch,state.pitch,ease);
   camZoom=lerp(camZoom,state.zoom,ease);
   expAmt=lerp(expAmt,state.explode?1:0,1-Math.exp(-dt*9));
  }

  const imp=clamp(state.impulse||0,0,1.2);
  const impOrig=state.impulseOrigin||{x:0,z:0};
  const focusIdx=state.focusIdx??-1;
  const wSlice=state.wSlice??-1;
  const wPlane=state.wPlane||'dual';
  const zSpread=1+expAmt*0.78;
  const wSpread=1+expAmt*0.62;
  const scanOn=Boolean(state.scanner);
  const scanU=(t*0.20)%1;
  const scanX=scanU*2-1;
  const hoverId=state.activeHitId||state.hoverHit?.id||null;

  const energy=clamp(computeEnergy(f)+imp*0.28,0,1.15);

  const isCymGL=f.type==='cymatics'&&Boolean(state.cymaticGLReady);
  q.setTransform(D,0,0,D,0,0);
  q.clearRect(0,0,W,H);

  if(!isCymGL){
   const bg=q.createLinearGradient(0,0,0,H);
   bg.addColorStop(0,'#050a14');
   bg.addColorStop(0.55,'#091122');
   bg.addColorStop(1,'#040811');
   q.fillStyle=bg;
   q.fillRect(0,0,W,H);

   const haloR=Math.min(W,H)*(0.74+energy*0.18);
   const halo=q.createRadialGradient(W*0.5,H*(is3?0.52:0.48),0,W*0.5,H*(is3?0.52:0.48),haloR);
   halo.addColorStop(0,rgba(ink,0.16+energy*0.10));
   halo.addColorStop(0.42,rgba(is4?magenta:purple,0.08+imp*0.07));
   halo.addColorStop(0.75,'rgba(12,24,48,0.12)');
   halo.addColorStop(1,'rgba(5,9,18,0)');
   q.fillStyle=halo;
   q.fillRect(0,0,W,H);

   const topGlow=q.createRadialGradient(W*0.5,-H*0.15,10,W*0.5,H*0.12,W*0.65);
   topGlow.addColorStop(0,rgba(ink,0.12+imp*0.08));
   topGlow.addColorStop(1,'rgba(0,0,0,0)');
   q.fillStyle=topGlow;
   q.fillRect(0,0,W,H);
  }

  const x0=compact?38:70,y0=50,x1=W-(compact?20:54),y1=H-64;
  const left=0.05*W,right=0.95*W;
  const cx=W*0.5,cy=H*0.495;
  const sc=Math.min((W-26)/2.82,(H-74)/2.08)*camZoom;
  const yaw=camYaw,pitch=camPitch;
  const co=Math.cos(yaw),si=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);

  const at=(x,y,z=0)=>{
   if(!is3&&!is4)return [lerp(x0,x1,(x+1)/2),lerp(y1,y0,(y+1)/2),1,0];
   const zs=z*zSpread;
   const xx=x*co+zs*si;
   const zz=zs*co-x*si;
   const yy=y*cp-zz*sp;
   const d=y*sp+zz*cp;
   const k=5.0/(5.0-clamp(d,-3.6,3.6));
   return [cx+xx*sc*k,cy-yy*sc*k,k,d];
  };

  const wA=state.wAngle??0.42;
  const cw1=Math.cos(wA),sw1=Math.sin(wA);
  const cw2=Math.cos(wA*0.63),sw2=Math.sin(wA*0.63);
  const at4=(x,y,z=0,w=0)=>{
   const ws=w*wSpread;
   const zs=z*(1+expAmt*0.42);
   let rx=x,ry=y,rz=zs,rw2=ws;
   if(wPlane==='xw'){
    rx=x*cw1-ws*sw1;rw2=x*sw1+ws*cw1;
   }else if(wPlane==='zw'){
    rz=zs*cw1-ws*sw1;rw2=zs*sw1+ws*cw1;
   }else if(wPlane==='yw'){
    ry=y*cw1-ws*sw1;rw2=y*sw1+ws*cw1;
   }else{
    rx=x*cw1-ws*sw1;
    const rw1=x*sw1+ws*cw1;
    rz=zs*cw2-rw1*sw2;
    rw2=zs*sw2+rw1*cw2;
   }
   const k4=3.15/(3.15-clamp(rw2,-1.95,1.95));
   const p3=at(rx*k4*0.78,ry*k4*0.78,rz*k4*0.78);
   return [p3[0],p3[1],p3[2]*k4,p3[3],rw2];
  };

  const wColor=(baseHex,age)=>age<=0.05?baseHex:age<0.5?mixHex(baseHex,cyan,age*1.1):mixHex(purple,magenta,(age-0.5)*1.5);
  const corrColor=(val)=>val>0.35?mint:val>=-0.05?cyan:coral;

  function addHit(def){
   if(!Number.isFinite(def.x)||!Number.isFinite(def.y))return;
   if(def.x<-12||def.x>W+12||def.y<-12||def.y>H+12)return;
   hitTargets.push(def);
  }

  function poly(ps,fillStyle,strokeColor,lineWidth=0.8,alpha=1,opts={}){
   if(ps.length<2)return;
   q.save();
   q.globalAlpha=clamp(alpha,0,1);
   if(opts.blend)q.globalCompositeOperation=opts.blend;
   q.beginPath();
   q.moveTo(ps[0][0],ps[0][1]);
   for(let j=1;j<ps.length;j++)q.lineTo(ps[j][0],ps[j][1]);
   q.closePath();
   if(fillStyle){q.fillStyle=fillStyle;q.fill();}
   if(strokeColor&&lineWidth>0){
    q.strokeStyle=strokeColor;q.lineWidth=lineWidth;q.lineJoin='round';
    if(opts.dash)q.setLineDash(opts.dash===true?[5,5]:opts.dash);
    q.stroke();
   }
   q.restore();
  }

  function path(ps,color,width=1,opacity=1,opts={}){
   if(ps.length<2)return;
   q.save();
   q.strokeStyle=color;
   q.globalAlpha=clamp(opacity,0,1);
   q.lineWidth=width;
   q.lineJoin='round';
   q.lineCap='round';
   if(opts.blend)q.globalCompositeOperation=opts.blend;
   if(opts.dash)q.setLineDash(opts.dash===true?[5,5]:opts.dash);
   q.beginPath();
   for(let j=0;j<ps.length;j++)j?q.lineTo(ps[j][0],ps[j][1]):q.moveTo(ps[j][0],ps[j][1]);
   if(opts.fill){q.closePath();q.fillStyle=opts.fill;q.fill();}
   q.stroke();
   q.restore();
  }

  function laserPath(ps,color,width=2.1,opacity=1,opts={}){
   if(ps.length<2)return;
   if(opts.dash){path(ps,color,width,opacity,opts);return;}
   q.save();
   q.lineJoin='round';
   q.lineCap='round';
   q.beginPath();
   q.moveTo(ps[0][0],ps[0][1]);
   for(let j=1;j<ps.length;j++)q.lineTo(ps[j][0],ps[j][1]);

   q.globalCompositeOperation='lighter';
   q.strokeStyle=color;
   q.globalAlpha=clamp(opacity*0.14,0,1);
   q.lineWidth=width*5.0;
   q.stroke();

   q.globalAlpha=clamp(opacity*0.28,0,1);
   q.lineWidth=width*2.4;
   q.stroke();

   q.globalCompositeOperation='source-over';
   q.globalAlpha=clamp(opacity*0.95,0,1);
   q.lineWidth=width;
   q.stroke();

   q.globalCompositeOperation='lighter';
   q.strokeStyle=mixHex(color,'#ffffff',0.70);
   q.globalAlpha=clamp(opacity*0.85,0,1);
   q.lineWidth=Math.max(0.85,width*0.42);
   q.stroke();
   q.restore();
  }

  function dot(pt,r,color,o=1,opts={}){
   q.save();
   q.globalAlpha=clamp(o,0,1);
   if(opts.blend)q.globalCompositeOperation=opts.blend;
   q.fillStyle=color;
   q.beginPath();
   q.arc(pt[0],pt[1],Math.max(0.4,r),0,tau);
   q.fill();
   q.restore();
  }

  function glowNode(pt,r,color,o=1){
   dot(pt,r*2.9,color,o*0.14,{blend:'lighter'});
   dot(pt,r*1.6,color,o*0.36,{blend:'lighter'});
   dot(pt,r*0.95,color,o*0.90);
   dot(pt,Math.max(1.2,r*0.46),mixHex(color,'#ffffff',0.82),o,{blend:'lighter'});
  }

  function drawControlHandle(pt,r,color,hitDef){
   const isHot=hoverId===hitDef.id;
   addHit({...hitDef,x:pt[0],y:pt[1],r:Math.max(18,r+12),color,prio:hitDef.prio??10});
   glowNode(pt,isHot?r*1.32:r,isHot?mixHex(color,'#ffffff',0.45):color,1);
   q.save();
   q.strokeStyle=isHot?'#ffffff':rgba(color,0.82);
   q.lineWidth=isHot?1.7:1.15;
   q.beginPath();
   q.arc(pt[0],pt[1],isHot?r+7.5:r+4.5,0,tau);
   q.stroke();
   if(isHot){
    q.strokeStyle=rgba(color,0.45);
    q.lineWidth=1;
    q.beginPath();
    q.arc(pt[0],pt[1],r+12.5,0,tau);
    q.stroke();
   }
   q.restore();
  }

  function label(msg,x,y,color=muted,align='left',size=compact?10:11,weight='500'){
   q.save();
   q.fillStyle=color;
   q.font=`${weight} ${size}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
   q.textAlign=align;
   q.fillText(msg,x,y);
   q.restore();
  }

  function drawHudBadge(msg,bx,by,borderCol,textCol=borderCol){
   q.save();
   q.font=`600 ${compact?8.5:9.5}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
   const tw=q.measureText(msg).width;
   const padX=8,h=20;
   q.fillStyle='rgba(7,13,25,0.88)';
   q.strokeStyle=rgba(borderCol,0.66);
   q.lineWidth=1;
   q.beginPath();
   q.roundRect(bx,by,tw+padX*2,h,5);
   q.fill();q.stroke();
   q.fillStyle=textCol;
   q.textAlign='left';
   q.fillText(msg,bx+padX,by+13.5);
   q.restore();
  }

  function drawCornerBrackets(lx,ty,rx,by,len,color,alpha){
   q.save();q.strokeStyle=color;q.globalAlpha=alpha;q.lineWidth=1.2;
   const segs=[
    [[lx,ty+len],[lx,ty],[lx+len,ty]],
    [[rx-len,ty],[rx,ty],[rx,ty+len]],
    [[lx,by-len],[lx,by],[lx+len,by]],
    [[rx-len,by],[rx,by],[rx,by-len]]
   ];
   for(const s0 of segs){q.beginPath();q.moveTo(s0[0][0],s0[0][1]);q.lineTo(s0[1][0],s0[1][1]);q.lineTo(s0[2][0],s0[2][1]);q.stroke();}
   q.restore();
  }

  function drawImpulseWave(is4DMode){
   if(imp<=0.015)return;
   const prog=clamp(1-imp,0,1);
   const r1=0.09+prog*1.38;
   const r2=Math.max(0.02,prog-0.14)*1.12;
   if(is4DMode){
    const ring1=Array.from({length:49},(_,i)=>{const a=i/48*tau;return at4(impOrig.x*0.5+Math.cos(a)*r1,Math.sin(a)*r1*0.6,impOrig.z*0.5,lerp(0.65,-0.65,prog));});
    laserPath(ring1,amberColor,1.9,imp*0.92);
    if(r2>0.05){
     const ring2=Array.from({length:41},(_,i)=>{const a=i/40*tau;return at4(impOrig.x*0.5+Math.cos(a)*r2,0,impOrig.z*0.5+Math.sin(a)*r2,lerp(0.45,-0.45,prog));});
     path(ring2,cyan,1.2,imp*0.75);
    }
   }else if(is3){
    const ring1=Array.from({length:53},(_,i)=>{const a=i/52*tau;return at(clamp(impOrig.x+Math.cos(a)*r1,-1.18,1.18),floorY,clamp(impOrig.z+Math.sin(a)*r1,-1.18,1.18));});
    laserPath(ring1,amberColor,2.0,imp*0.92);
    if(r2>0.05){
     const ring2=Array.from({length:45},(_,i)=>{const a=i/44*tau;return at(clamp(impOrig.x+Math.cos(a)*r2,-1.18,1.18),floorY+0.02,clamp(impOrig.z+Math.sin(a)*r2,-1.18,1.18));});
     path(ring2,cyan,1.25,imp*0.72);
    }
    glowNode(at(impOrig.x,floorY,impOrig.z),4.5*imp+1.5,amberColor,imp);
   }else{
    const cPt=at(impOrig.x,0);
    q.save();
    q.strokeStyle=rgba(amberColor,imp*0.85);
    q.lineWidth=2.2;
    q.beginPath();q.arc(cPt[0],cPt[1],14+prog*Math.min(W,H)*0.48,0,tau);q.stroke();
    q.strokeStyle=rgba(cyan,imp*0.55);
    q.lineWidth=1.2;
    q.beginPath();q.arc(cPt[0],cPt[1],6+prog*Math.min(W,H)*0.28,0,tau);q.stroke();
    q.restore();
   }
  }

  function drawHoverOverlay(){
   if(!hoverId)return;
   const target=hitTargets.find(h=>h.id===hoverId);
   if(!target)return;
   const col=target.color||ink;
   q.save();
   q.strokeStyle=col;
   q.lineWidth=1.2;
   q.setLineDash([3,3]);
   q.beginPath();q.arc(target.x,target.y,15,0,tau);q.stroke();
   q.setLineDash([]);
   q.restore();

   if(compact)return;
   const lines=[target.label];
   if(target.valueText)lines.push(target.valueText);
   if(target.hint)lines.push(target.hint);
   q.save();
   q.font='600 9.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
   let maxW=108;
   for(const ln of lines)maxW=Math.max(maxW,q.measureText(ln).width+18);
   const boxH=12+lines.length*14;
   const bx=clamp(target.x+18,12,W-maxW-12);
   const by=clamp(target.y-boxH/2,40,H-boxH-48);
   q.fillStyle='rgba(7,13,26,0.94)';
   q.strokeStyle=rgba(col,0.78);
   q.lineWidth=1.1;
   q.beginPath();q.roundRect(bx,by,maxW,boxH,6);q.fill();q.stroke();
   q.restore();
   lines.forEach((ln,i)=>label(ln,bx+9,by+16+i*14,i===0?col:i===1?'#f0f6ff':muted,'left',i===2?8.5:9.5,i===0?'700':'500'));
  }

  const range=[f.min??-1,f.max??1];
  const Y=v=>clamp((v-range[0])/(range[1]-range[0]))*2-1;
  const floorY=-0.78;
  const isFreqAxis=(s.axis[0]||'').includes('20 Hz');

  function formatXTick(u){
   const a0=s.axis[0]||'';
   if(a0.includes('20 Hz')){
    const hz=20*Math.pow(1000,u);
    return hz>=1000?(hz/1000).toFixed(hz>=10000?0:1)+'k':Math.round(hz)+'';
   }
   if(a0.includes('−60 dB'))return Math.round(lerp(-60,0,u))+'dB';
   if(a0.includes('−36 dB'))return Math.round(lerp(-36,0,u))+'dB';
   if(a0.includes('−50'))return Math.round(lerp(-50,50,u))+'¢';
   if(a0.includes('Neg in'))return ((u*2-1)>=0?'+':'')+(u*2-1).toFixed(1);
   return Math.round(u*100)+'%';
  }

  function formatYTick(u){
   const unit=f.yUnit;
   if(unit==='eq-db'){
    const span=s.model==='master-eq'?12:36;
    const db=Math.round((u-0.5)*span);
    return db===0?'0dB':(db>0?'+':'')+db+'dB';
   }
   if(unit==='comp-db'){
    const minDb=f.minDb??-60;
    return Math.round(lerp(minDb,0,u))+'dB';
   }
   if(unit==='spec-db')return Math.round(lerp(-48,0,u))+'dB';
   if(unit==='lufs')return Math.round(lerp(-36,0,u))+' LU';
   if(range[0]===-1&&range[1]===1){
    return Math.abs(u-0.5)<0.01?'0.0':(u>0.5?'+':'')+((u-0.5)*2).toFixed(1);
   }
   return Math.round(lerp(range[0],range[1],u)*100)+'%';
  }

  function formatProbeVal(v){
   const unit=f.yUnit;
   if(unit==='eq-db'){
    const span=s.model==='master-eq'?12:36;
    const db=(v-0.5)*span;
    return (db>=0?'+':'')+db.toFixed(1)+' dB';
   }
   if(unit==='comp-db'){
    const minDb=f.minDb??-60;
    return lerp(minDb,0,v).toFixed(1)+' dB';
   }
   if(unit==='spec-db')return lerp(-48,0,v).toFixed(1)+' dB';
   if(unit==='lufs')return lerp(-36,0,v).toFixed(1)+' LUFS';
   if(range[0]===-1&&range[1]===1)return (v>=0?'+':'')+v.toFixed(2);
   return Math.round(v*100)+'%';
  }

  function fmtCtrlVal(pIdx){
   const p=s.controls[pIdx];
   if(!p)return '';
   const cur=state.values?.[pIdx]??p.value;
   return (Number.isInteger(cur)?cur:Number(cur).toFixed(1))+p.unit;
  }

  function buildPathHandles(main){
   const handles=[];
   if(s.model==='eq'||s.model==='master-eq'){
    (f.bands??[0.18,0.50,0.82]).forEach((u,i)=>{
     handles.push({id:'band-'+i,u,color:main.color,paramY:i,cursor:'ns-resize',label:s.controls[i].label,valueText:fmtCtrlVal(i),hint:'Drag up or down for gain'});
    });
   }else if(s.model==='eq-dyn'){
    const u=(f.bands&&f.bands[0])??0.55;
    handles.push({id:'dyn-node',u,color:amberColor,paramX:0,paramY:2,invertY:true,cursor:'move',label:s.controls[0].label+' / '+s.controls[2].label,valueText:fmtCtrlVal(0)+' · '+fmtCtrlVal(2),hint:'Drag X freq, Y range'});
   }else if(s.model==='filter'){
    const u=(f.bands&&f.bands[0])??0.52;
    handles.push({id:'flt-node',u,color:cyan,paramX:0,paramY:1,cursor:'move',label:s.controls[0].label+' / '+s.controls[1].label,valueText:fmtCtrlVal(0)+' · '+fmtCtrlVal(1),hint:'Drag X cutoff, Y resonance'});
   }else if(s.model==='compress'||s.model==='master-comp'){
    const u=(f.bands&&f.bands[0])??0.65;
    handles.push({id:'comp-knee',u,color:amberColor,paramX:0,paramY:1,invertY:true,cursor:'move',label:'Knee · '+s.controls[1].label,valueText:fmtCtrlVal(0)+' · '+fmtCtrlVal(1),hint:'Drag X threshold, Y ratio'});
   }else if(s.model==='tanh'||s.model==='clip'||s.model==='distort'){
    handles.push({id:'shaper-drive',u:0.74,color:amberColor,paramX:0,paramY:1,cursor:'move',label:s.controls[0].label+' / '+s.controls[1].label,valueText:fmtCtrlVal(0)+' · '+fmtCtrlVal(1),hint:'Drag X drive, Y shape'});
   }else if(s.model==='autopan'){
    handles.push({id:'pan-ctrl',u:0.50,color:cyan,paramX:1,paramY:0,cursor:'move',label:s.controls[1].label+' / '+s.controls[0].label,valueText:fmtCtrlVal(1)+' · '+fmtCtrlVal(0),hint:'Drag for pan depth and rate'});
   }else{
    handles.push({id:'p-node-0',u:0.28,color:main.color,paramY:0,cursor:'ns-resize',label:s.controls[0].label,valueText:fmtCtrlVal(0),hint:'Drag up or down to tweak'});
    if(s.controls[1])handles.push({id:'p-node-1',u:0.72,color:cyan,paramY:1,cursor:'ns-resize',label:s.controls[1].label,valueText:fmtCtrlVal(1),hint:'Drag up or down to tweak'});
   }
   return handles;
  }

  function draw2DFftUnderlay(){
   if(is3||!isFreqAxis||f.type!=='paths')return;
   const bars=compact?28:48;
   const pMod=state.profile==='Drums'?2.1:state.profile==='Mix'?1.4:1.0;
   const sculpt=typeof f.fftSculpt==='function'?f.fftSculpt:null;
   q.save();
   for(let i=0;i<bars;i++){
    const u=(i+0.5)/bars;
    const bx=lerp(x0+2,x1-2,u);
    const bw=Math.max(2,(x1-x0)/bars-2.2);
    const rawSpec=clamp(0.20+0.40*Math.exp(-((u-0.27)**2)/0.09)+0.22*Math.exp(-((u-0.64)**2)/0.14)+0.14*Math.sin(u*18+t*1.6*pMod)*Math.cos(u*7-t*0.9)+imp*0.24*Math.exp(-((u-0.42)**2)/0.18),0.04,0.88);
    const gainFactor=sculpt?clamp(sculpt(u)*1.45,0.06,1.65):1;
    const postSpec=clamp(rawSpec*gainFactor,0.03,0.94);
    const rawBh=(y1-y0)*rawSpec*0.56;
    const postBh=(y1-y0)*postSpec*0.60;
    if(sculpt){
     q.fillStyle='rgba(140,168,206,0.16)';
     q.fillRect(bx-bw/2,y1-rawBh,bw,1.2);
    }
    const by=y1-postBh;
    q.fillStyle=rgba(ink,0.075+postSpec*0.055);
    q.fillRect(bx-bw/2,by,bw,postBh);
    q.fillStyle=rgba(ink,0.28);
    q.fillRect(bx-bw/2,by,bw,1.4);
   }
   q.restore();
  }

  function draw3DFftHorizon(){
   if(!is3||!isFreqAxis||f.type!=='paths')return;
   const bars=compact?18:28;
   const pMod=state.profile==='Drums'?2.1:state.profile==='Mix'?1.4:1.0;
   const sculpt=typeof f.fftSculpt==='function'?f.fftSculpt:null;
   const zBack=-0.95;
   const ridge=[];
   for(let i=0;i<bars;i++){
    const u=(i+0.5)/bars, x=u*2-1;
    const rawSpec=clamp(0.18+0.36*Math.exp(-((u-0.27)**2)/0.09)+0.20*Math.exp(-((u-0.64)**2)/0.14)+0.12*Math.sin(u*18+t*1.6*pMod)*Math.cos(u*7-t*0.9)+imp*0.28,0.04,0.86);
    const postSpec=clamp(rawSpec*(sculpt?clamp(sculpt(u)*1.45,0.08,1.55):1),0.04,0.94);
    const yTop=floorY+0.05+postSpec*1.06;
    const pB=at(x,floorY,zBack), pT=at(x,yTop,zBack);
    path([pB,pT],rgba(ink,0.22+postSpec*0.24),compact?2.4:3.6,0.75);
    dot(pT,1.8,mixHex(ink,'#ffffff',0.55),0.72,{blend:'lighter'});
    ridge.push(pT);
   }
   path(ridge,cyan,1.0,0.42);
  }

  function drawScanner3D(){
   if(!scanOn)return;
   if(is3){
    const scanQuad=[at(scanX,floorY,1.02),at(scanX,floorY,-1.02),at(scanX,0.80,-1.02),at(scanX,0.80,1.02)];
    poly(scanQuad,rgba(cyan,0.075),rgba(cyan,0.52),1.0,0.95);
    laserPath([at(scanX,floorY,1.02),at(scanX,floorY,-1.02)],cyan,1.4,0.75);
    if(f.type==='paths'&&f.arr.length){
     const solid=f.arr.filter(l=>!l.dash);
     const main=solid[solid.length-1]||f.arr[0];
     const val=main.fn(scanU);
     const pHit=at(scanX,Y(val)*0.84,main.z);
     glowNode(pHit,5.2,cyan,1);
     if(!compact)drawHudBadge(`SWEEP · ${formatXTick(scanU)} · ${formatProbeVal(val)}`,W-232,44,cyan,'#eef6ff');
    }else if(f.type==='bars'&&f.arr.length){
     const bIdx=Math.min(f.arr.length-1,Math.floor(scanU*f.arr.length));
     const b=f.arr[bIdx];
     const pHit=at(2*b.x-1,floorY+b.wet*1.48,0.26);
     glowNode(pHit,5.0,cyan,1);
     if(!compact)drawHudBadge(`SWEEP · BAND ${bIdx+1} · ${Math.round(b.wet*100)}%`,W-228,44,cyan,'#eef6ff');
    }else if(!compact){
     drawHudBadge(`SWEEP · ${formatXTick(scanU)}`,W-158,44,cyan,'#eef6ff');
    }
   }else if(!is4){
    const pTop=at(scanX,1),pBot=at(scanX,-1);
    laserPath([pBot,pTop],cyan,1.5,0.82);
    if(f.type==='paths'&&f.arr.length){
     const solid=f.arr.filter(l=>!l.dash);
     const main=solid[solid.length-1]||f.arr[0];
     const val=main.fn(scanU);
     glowNode(at(scanX,Y(val)),5.0,cyan,1);
     if(!compact)drawHudBadge(`SWEEP · ${formatXTick(scanU)} · ${formatProbeVal(val)}`,x1-202,y0+8,cyan,'#eef6ff');
    }
   }
  }

  function backdrop(){
   if(is3){
    const floorPts=[at(-1.06,floorY,-1.06),at(1.06,floorY,-1.06),at(1.06,floorY,1.06),at(-1.06,floorY,1.06)];
    const flGrad=q.createLinearGradient(cx,at(0,floorY,-1.06)[1],cx,at(0,floorY,1.06)[1]);
    flGrad.addColorStop(0,rgba(ink,0.03));
    flGrad.addColorStop(0.5,rgba(ink,0.09+imp*0.06));
    flGrad.addColorStop(1,rgba(purple,0.045));
    poly(floorPts,flGrad,rgba(ink,0.34),1,0.9);

    const backPts=[at(-1.04,floorY,-1.04),at(1.04,floorY,-1.04),at(1.04,0.78,-1.04),at(-1.04,0.78,-1.04)];
    const bpGrad=q.createLinearGradient(cx,at(0,0.78,-1.04)[1],cx,at(0,floorY,-1.04)[1]);
    bpGrad.addColorStop(0,rgba(ink,0.06));
    bpGrad.addColorStop(1,'rgba(8,14,28,0.01)');
    poly(backPts,bpGrad,rgba(ink,0.22),0.85,0.85);

    for(let j=0;j<=12;j++){
     const v=-1+j*(2/12);
     const major=j===0||j===6||j===12;
     path([at(-1,floorY,v),at(1,floorY,v)],major?ink:grid,major?1.05:0.7,major?0.46:0.28);
     path([at(v,floorY,-1),at(v,floorY,1)],major?ink:grid,major?1.05:0.7,major?0.46:0.28);
    }

    if(!compact){
     for(const u of [0.25,0.5,0.75]){
      const fp=at(u*2-1,floorY,1.12);
      if(fp[1]<H-44)label(formatXTick(u),fp[0],fp[1]+4,rgba(muted,0.62),'center',8.5);
     }
    }

    // Calibrated 3D Y-axis scale posts on backplane
    for(let j=0;j<=4;j++){
     const u=j/4, y=lerp(floorY,0.74,u);
     if(j>0)path([at(-1,y,-1.02),at(1,y,-1.02)],j===2?ink:grid,0.8,j===2?0.34:0.20,{dash:j===2?[4,6]:false});
     if(!compact&&(j===0||j===2||j===4)&&f.type==='paths'){
      const yp=at(-1.08,y,-1.02);
      if(yp[0]>12&&yp[0]<W-30)label(formatYTick(u),yp[0]-4,yp[1]+3,rgba(muted,0.68),'right',8);
     }
    }
    for(const x of [-1,0,1]){
     path([at(x,floorY,-1.02),at(x,0.76,-1.02)],x===0?grid:ink,x===0?0.7:1,x===0?0.24:0.42);
    }
    for(const [cx0,cz0] of [[-1,-1],[1,-1],[-1,1],[1,1]]){
     glowNode(at(cx0,floorY,cz0),2.1,ink,0.72);
    }

    draw3DFftHorizon();
    drawImpulseWave(false);

    const rippleR=0.32+((t*0.18)%1)*0.68;
    const rippleA=(1-((t*0.18)%1))*0.15;
    if(rippleA>0.02){
     const rp=Array.from({length:49},(_,i)=>{const a=i/48*tau;return at(Math.cos(a)*rippleR,floorY,Math.sin(a)*rippleR);});
     path(rp,ink,0.9,rippleA);
    }

    for(let i=0;i<36;i++){
     const a=rnd(i+282),b=rnd(i+7),c0=rnd(i+55);
     const driftY=((b+t*0.035*(0.4+rnd(i+91)))%1);
     const px=(a-0.5)*2.55+Math.sin(t*0.5+i)*0.04;
     const py=lerp(floorY+0.05,0.82,driftY);
     const pz=(c0-0.5)*2.1;
     const pt=at(px,py,pz);
     const depthFade=clamp((pt[2]-0.65)*1.4,0.12,1);
     dot(pt,(i%5===0?1.7:1.0)*pt[2],i%4===0?cyan:ink,depthFade*(i%3?0.15:0.30),{blend:'lighter'});
    }

    drawCornerBrackets(10,36,W-10,H-36,10,ink,0.28);
   }else{
    const stageGrad=q.createLinearGradient(0,y0,0,y1);
    stageGrad.addColorStop(0,'rgba(12,22,40,0.45)');
    stageGrad.addColorStop(0.5,'rgba(7,14,27,0.35)');
    stageGrad.addColorStop(1,'rgba(10,18,34,0.52)');
    q.fillStyle=stageGrad;
    q.fillRect(x0,y0,x1-x0,y1-y0);

    draw2DFftUnderlay();
    drawImpulseWave(false);

    const cols=compact?4:8, rowsCount=6;
    for(let i=0;i<=cols;i++){
     const u=i/cols,x=lerp(x0,x1,u);
     const major=i===0||i===cols||i===cols/2;
     path([[x,y0],[x,y1]],major?rgba(ink,0.34):grid,major?1:0.75,major?0.78:0.42);
     if(!compact&&i>0&&i<cols&&i%2===0){
      label(formatXTick(u),x,y1+14,rgba(muted,0.68),'center',9);
     }
    }
    for(let i=0;i<=rowsCount;i++){
     const u=1-i/rowsCount;
     const y=lerp(y0,y1,i/rowsCount);
     const major=i===0||i===rowsCount||i===rowsCount/2;
     path([[x0,y],[x1,y]],major?rgba(ink,0.34):grid,major?1:0.75,major?0.78:0.40);
     path([[x0-5,y],[x0,y]],ink,1,major?0.75:0.35);
     if(!compact&&major&&f.type==='paths'){
      label(formatYTick(u),x0-9,y+3,rgba(muted,0.72),'right',8.5);
     }
    }

    q.save();
    q.fillStyle='rgba(120,231,255,0.018)';
    for(let sy=y0+3;sy<y1;sy+=6)q.fillRect(x0,sy,x1-x0,1);
    q.restore();

    drawCornerBrackets(x0-3,y0-3,x1+3,y1+3,10,ink,0.55);
    if(compact||f.type!=='paths')label('Y',x0-18,y0+4,ink,'center',10,'600');
   }

   label(s.axis[0],left,H-14,muted,'left',compact?9:10);
   label(s.axis[1],right,H-14,muted,'right',compact?9:10);
   if(!compact)label(s.axis[2],cx,24,ink,'center',11,'600');
  }

  // =========================================================================
  // INTERACTIVE 4D RENDERER (Multi-plane XW/ZW/YW/Dual + W-Spine + Hit Testing)
  // =========================================================================
  function render4D(){
   const tx=0.94,ty=0.68,tz=0.94,tw=0.72;
   const verts=[];
   for(let i=0;i<16;i++){
    const vx=(i&1)?tx:-tx, vy=(i&2)?ty:-ty, vz=(i&4)?tz:-tz, vw=(i&8)?tw:-tw;
    verts.push(at4(vx,vy,vz,vw));
   }
   for(let i=0;i<16;i++){
    for(let bit=0;bit<4;bit++){
     const j=i^(1<<bit);
     if(j<=i)continue;
     const isHyper=bit===3;
     const isInner=!(i&8)&&!(j&8);
     const col=isHyper?magenta:isInner?purple:ink;
     const alpha=isHyper?(0.26+imp*0.18):isInner?0.16:0.24;
     path([verts[i],verts[j]],col,isHyper?1.0:0.75,alpha,{dash:isHyper?[4,6]:false});
    }
   }
   for(let i=0;i<16;i++){
    const outer=Boolean(i&8);
    glowNode(verts[i],outer?1.9:1.35,outer?ink:magenta,outer?0.58:0.40);
   }

   drawImpulseWave(true);

   const epochList=slices&&slices.length?slices:[{w:0.5,age:0,u:1,frame:f}];
   const activeSliceIdx=wSlice>=0&&wSlice<epochList.length?wSlice:epochList.length-1;

   if(f.type==='paths'){
    const epochCurves=[];
    for(let eIdx=0;eIdx<epochList.length;eIdx++){
     const ep=epochList[eIdx];
     const solid=ep.frame.arr.filter(l=>!l.dash);
     const main=solid[solid.length-1]||ep.frame.arr[0];
     if(!main)continue;
     const steps=52;
     const hasPhase=typeof ep.frame.phaseFn==='function';
     const pts=Array.from({length:steps+1},(_,i)=>{
      const u=i/steps;
      const ny=Y(main.fn(u))*0.82;
      const nz=hasPhase?(main.z*0.42+ep.frame.phaseFn(u)*0.48):main.z*0.72;
      return at4(u*2-1,ny,nz,ep.w);
     });
     epochCurves.push({eIdx,ep,main,pts});
    }

    // Translucent spacetime membranes bridging adjacent W slices
    for(let k=0;k<epochCurves.length-1;k++){
     const cA=epochCurves[k],cB=epochCurves[k+1];
     const col=wColor(cB.main.color,cB.ep.age);
     const dim=wSlice>=0&&cA.eIdx!==wSlice&&cB.eIdx!==wSlice?0.24:1;
     poly([...cA.pts,...cB.pts.slice().reverse()],rgba(col,(0.08+(1-cB.ep.age)*0.12)*dim),null,0,1);
    }

    // 4D Worldlines + traveling sparks connecting W1 -> W5
    if(epochCurves.length>=2){
     const steps=epochCurves[0].pts.length-1;
     for(let i=0;i<=steps;i+=4){
      const wl=epochCurves.map(ec=>ec.pts[i]);
      path(wl,i%8===0?cyan:magenta,0.72,wSlice>=0?0.16:0.28);
      if(i%12===0){
       const sparkU=((t*(0.45+imp*0.9)+i*0.07)%1)*(wl.length-1);
       const si0=Math.min(wl.length-2,Math.floor(sparkU)),sf=sparkU-si0;
       dot([lerp(wl[si0][0],wl[si0+1][0],sf),lerp(wl[si0][1],wl[si0+1][1],sf)],2.1,i%24===0?cyan:magenta,0.82,{blend:'lighter'});
      }
     }
    }

    for(const {eIdx,ep,main,pts} of epochCurves){
     const isFocusedSlice=eIdx===activeSliceIdx;
     const isDim=wSlice>=0&&!isFocusedSlice;
     const col=wColor(main.color,ep.age);
     if(isFocusedSlice){
      for(const l of ep.frame.arr){
       if(l===main)continue;
       const lPts=Array.from({length:56},(_,i)=>{const u=i/55;return at4(u*2-1,Y(l.fn(u))*0.82,l.z*0.72,ep.w);});
       path(lPts,l.color,l.dash?1.0:1.4,l.dash?0.42:0.68,{dash:l.dash?[5,5]:false});
      }
      laserPath(pts,wSlice>=0?mixHex(col,'#ffffff',0.25):main.color,2.4,0.98);

      // Control handles directly draggable in 4D!
      const hList=buildPathHandles(main);
      const hasP=typeof ep.frame.phaseFn==='function';
      for(const hd of hList){
       const ny=Y(main.fn(hd.u))*0.82;
       const nz=hasP?(main.z*0.42+ep.frame.phaseFn(hd.u)*0.48):main.z*0.72;
       const tail=epochCurves.map(ec=>{
        const hp=typeof ec.ep.frame.phaseFn==='function';
        const zn=hp?(ec.main.z*0.42+ec.ep.frame.phaseFn(hd.u)*0.48):ec.main.z*0.72;
        return at4(hd.u*2-1,Y(ec.main.fn(hd.u))*0.82,zn,ec.ep.w);
       });
       if(tail.length>1)laserPath(tail,magenta,1.15,0.62);
       drawControlHandle(at4(hd.u*2-1,ny,nz,ep.w),4.8,hd.color,hd);
      }

      if(f.dspKind==='comp'){
       const liveTraj=epochCurves.map(ec=>at4(ec.ep.frame.liveIn*2-1,Y(ec.ep.frame.liveOut)*0.82,ec.main.z*0.72,ec.ep.w));
       laserPath(liveTraj,amberColor,1.8,0.9);
       const pUnity=at4(ep.frame.liveIn*2-1,Y(ep.frame.liveIn)*0.82,main.z*0.72,ep.w);
       const pComp=at4(ep.frame.liveIn*2-1,Y(ep.frame.liveOut)*0.82,main.z*0.72,ep.w);
       laserPath([pUnity,pComp],coral,2.4,0.95);
       glowNode(pComp,5.4,amberColor,1);
       if(!compact)drawHudBadge(`GR  -${ep.frame.grDb.toFixed(1)} dB`,14,44,coral,coral);
      }

      if(f.dspKind==='shaper'){
       const livePt=at4(ep.frame.liveIn*2-1,Y(ep.frame.liveOut)*0.82,main.z*0.72,ep.w);
       glowNode(livePt,5.2,amberColor,1);
       if(ep.frame.ceiling!=null){
        const cyTop=Y((ep.frame.ceiling+1)/2)*0.82,cyBot=Y((1-ep.frame.ceiling)/2)*0.82;
        path([at4(-1,cyTop,0.3,ep.w),at4(1,cyTop,0.3,ep.w)],coral,1.2,0.65,{dash:[4,4]});
        path([at4(-1,cyBot,0.3,ep.w),at4(1,cyBot,0.3,ep.w)],coral,1.2,0.65,{dash:[4,4]});
       }
       if(ep.frame.harmonics){
        ep.frame.harmonics.forEach((amp,hi)=>{
         const hx=-0.75+hi*0.25;
         const pB=at4(hx,-0.68,-0.65,ep.w),pT=at4(hx,-0.68+amp*0.95,-0.65,ep.w);
         laserPath([pB,pT],hi%2?magenta:cyan,2.0,0.78);
         glowNode(pT,2.4,hi%2?magenta:cyan,0.9);
        });
       }
      }

      if(f.orbit){
       const orbTraj=epochList.map(e0=>at4(e0.frame.orb*0.85,0.28,Math.cos(e0.frame.orb*Math.PI*0.5)*0.55,e0.w));
       laserPath(orbTraj,cyan,1.8,0.88);
       glowNode(orbTraj[activeSliceIdx],5.8,ink,1);
      }

      if(f.lufsReadout&&!compact)drawHudBadge(f.lufsReadout,14,44,cyan,'#eef5ff');
      if(f.dynReadout&&!compact)drawHudBadge(f.dynReadout,14,44,amberColor,amberColor);

      if(f.dspKind!=='comp'&&f.dspKind!=='shaper'&&!f.orbit){
       for(const off of [0,0.5]){
        const pu=((t*(0.26+imp*0.35)+off)%1);
        const nz=hasP?(main.z*0.42+ep.frame.phaseFn(pu)*0.48):main.z*0.72;
        glowNode(at4(pu*2-1,Y(main.fn(pu))*0.82,nz,ep.w),off===0?3.6:2.6,off===0?'#ffffff':cyan,0.94);
       }
      }
     }else{
      path(pts,col,1.05+(1-ep.age)*0.8,(0.28+(1-ep.age)*0.45)*(isDim?0.24:1));
     }
    }

    // 4D Volumetric Cross-Section Hyper-Scanner
    if(scanOn&&epochCurves.length){
     const sPts=epochCurves.map(ec=>{
      const hasP=typeof ec.ep.frame.phaseFn==='function';
      const nz=hasP?(ec.main.z*0.42+ec.ep.frame.phaseFn(scanU)*0.48):ec.main.z*0.72;
      return at4(scanX,Y(ec.main.fn(scanU))*0.82,nz,ec.ep.w);
     });
     const plane4=[at4(scanX,-0.68,-0.6,epochList[0].w),at4(scanX,-0.68,0.6,epochList[epochList.length-1].w),at4(scanX,0.68,0.6,epochList[epochList.length-1].w),at4(scanX,0.68,-0.6,epochList[0].w)];
     poly(plane4,rgba(cyan,0.08),rgba(cyan,0.45),0.95,0.9);
     laserPath(sPts,cyan,2.1,0.96);
     for(const sp of sPts)glowNode(sp,3.2,cyan,0.95);
     const activeCurve=epochCurves[activeSliceIdx]||epochCurves[epochCurves.length-1];
     const val=activeCurve.main.fn(scanU);
     if(!compact)drawHudBadge(`4D SWEEP · ${formatXTick(scanU)} · ${formatProbeVal(val)}`,W-258,44,cyan,'#eef6ff');
    }
   }else if(f.type==='bars'){
    const stride=f.arr.length>20?2:1;
    for(let eIdx=0;eIdx<epochList.length;eIdx++){
     const ep=epochList[eIdx],isNow=eIdx===activeSliceIdx;
     const isDim=wSlice>=0&&!isNow;
     const bars=ep.frame.arr;
     const spW=(2/bars.length)*0.72*stride;
     for(let j=0;j<bars.length;j+=stride){
      const b=bars[j],x=2*b.x-1,h=Math.max(0.04,b.wet*1.30);
      const zone=b.x<0.33?0:b.x<0.67?1:2;
      const fDim=(focusIdx>=0&&focusIdx!==zone)?0.28:1;
      const col=wColor(b.color,ep.age);
      const p0=at4(x-spW*0.45,-0.68,0,ep.w),p1=at4(x+spW*0.45,-0.68,0,ep.w);
      const p2=at4(x+spW*0.45,-0.68+h,0,ep.w),p3=at4(x-spW*0.45,-0.68+h,0,ep.w);
      if(isNow){
       poly([p0,p1,p2,p3],rgba(b.color,0.55*fDim),mixHex(b.color,'#ffffff',0.55),1.0,0.95*fDim);
       glowNode(at4(x,-0.68+h,0.14,ep.w),2.4,b.color,0.92*fDim);
      }else{
       poly([p0,p1,p2,p3],rgba(col,(0.10+(1-ep.age)*0.14)*(isDim?0.25:1)*fDim),rgba(col,0.34*(isDim?0.25:1)),0.7,0.85);
      }
     }
    }
    const nowEp=epochList[activeSliceIdx]||epochList[epochList.length-1];
    const nowW=nowEp.w;
    for(const cx0 of f.crossovers??[]){
     const gx=cx0*2-1;
     path([at4(gx,-0.68,-0.4,nowW),at4(gx,0.72,0.4,nowW)],amberColor,1.1,0.55,{dash:[4,4]});
    }
    const ridge=nowEp.frame.arr.map(b=>at4(2*b.x-1,-0.68+b.wet*1.30,0,nowW));
    laserPath(ridge,ink,1.6,0.88);
    // 3 clickable & draggable zone control orbs in 4D
    [0.18,0.50,0.82].forEach((zu,zi)=>{
     if(!s.controls[zi])return;
     const near=nowEp.frame.arr[Math.min(nowEp.frame.arr.length-1,Math.floor(zu*nowEp.frame.arr.length))];
     const pOrb=at4(zu*2-1,-0.68+(near?.wet??0.5)*1.30+0.14,0.16,nowW);
     drawControlHandle(pOrb,4.6,near?.color||ink,{id:'bar-zone-'+zi,kind:'focus-drag',index:zi,paramY:zi,cursor:'ns-resize',label:s.controls[zi].label,valueText:fmtCtrlVal(zi),hint:'Tap to solo, drag up or down'});
    });
    if(focusIdx>=0&&!compact&&s.controls[focusIdx])drawHudBadge(`ZONE SOLO · ${s.controls[focusIdx].label.toUpperCase()} · ${fmtCtrlVal(focusIdx)}`,14,44,ink,'#eef6ff');
   }else if(f.type==='cloud'){
    for(let k=0;k<4;k++){
     const wVal=lerp(-0.62,0.62,k/3);
     const r0=Math.sqrt(Math.max(0.15,1-wVal*wVal))*0.90;
     const cRing=Array.from({length:65},(_,i)=>{const a=i/64*tau;return at4(Math.cos(a)*r0,Math.sin(a)*r0,0,wVal);});
     path(cRing,wColor(purple,1-k/3),1.05,0.40);
    }
    const pts4=f.points.map((z,i)=>{
     const wCoord=lerp(0.68,-0.68,z.age??(i/Math.max(1,f.points.length)));
     return {z,pt:at4(z.x,z.y,z.z*0.75,wCoord),wCoord};
    }).sort((a,b)=>a.pt[3]-b.pt[3]);
    path(pts4.slice(0,95).map(p0=>p0.pt),cyan,0.95,0.26,{blend:'lighter'});
    for(const {z,pt,wCoord} of pts4){
     const col=wColor(z.color,clamp((0.7-wCoord)/1.4));
     const pr=(compact?1.5:2.2)*clamp(pt[2],0.5,2.2);
     dot(pt,pr*2.1,col,z.alpha*0.16,{blend:'lighter'});
     dot(pt,pr,col,z.alpha*0.92);
     if(z.alpha>0.68)dot(pt,pr*0.45,'#ffffff',0.82,{blend:'lighter'});
    }
    drawControlHandle(at4(0.74,0,0,0.45),5.0,ink,{id:'cloud-ctrl',paramX:0,paramY:1,cursor:'move',label:s.controls[0].label+' / '+s.controls[1].label,valueText:fmtCtrlVal(0)+' · '+fmtCtrlVal(1),hint:'Drag to tweak width and balance'});
    if(f.correlation!=null&&!compact){
     const cc=corrColor(f.correlation);
     drawHudBadge(`CORR  ${f.correlation>=0?'+':''}${f.correlation.toFixed(2)}`,14,44,cc,cc);
    }
   }else if(f.type==='chain'){
    const N=f.nodes.length;
    const pastFrame=epochList[0].frame;
    const nowPos=[],pastPos=[];
    f.nodes.forEach((n,i)=>{
     const x=-0.86+i*1.72/Math.max(1,N-1);
     const yNow=(n.level-0.5)*0.55;
     const yPast=((pastFrame.nodes?.[i]?.level??n.level)-0.5)*0.55;
     const z=Math.cos(i*0.9)*0.20;
     nowPos.push(at4(x,yNow,z,0.58));
     pastPos.push(at4(x,yPast,z,-0.62));
    });
    path(pastPos,purple,1.2,0.44,{dash:[4,5]});
    laserPath(nowPos,ink,2.1,0.90);
    poly([...nowPos,...pastPos.slice().reverse()],rgba(ink,0.10),null,0,1);

    for(let pulse=0;pulse<3;pulse++){
     const u=((t*(0.42+imp*0.75)+pulse/3)%1)*(N-1);
     const i0=Math.min(N-2,Math.floor(u)),frac=u-i0;
     glowNode([lerp(nowPos[i0][0],nowPos[i0+1][0],frac),lerp(nowPos[i0][1],nowPos[i0+1][1],frac)],3.8+imp*1.6,'#ffffff',0.96);
    }

    f.nodes.forEach((n,i)=>{
     const pNow=nowPos[i],pPast=pastPos[i];
     const isFoc=focusIdx===i;
     const dim=focusIdx>=0&&!isFoc?0.34:1;
     laserPath([pPast,pNow],wColor(n.color,0.45),isFoc?2.0:1.2,0.68*dim);
     dot(pPast,5.5,purple,0.48*dim);
     const size=(compact?12:18)*(isFoc?1.24:1);
     q.save();
     q.globalAlpha=dim;
     q.strokeStyle=isFoc?'#ffffff':n.color;q.lineWidth=isFoc?2.8:2.2;
     q.beginPath();q.arc(pNow[0],pNow[1],size,-Math.PI/2,-Math.PI/2+tau*n.level);q.stroke();
     q.restore();
     glowNode(pNow,(3.8+n.level*4.6)*(isFoc?1.25:1),n.color,0.98*dim);
     addHit({id:'chain-4d-'+i,kind:'focus',index:i,x:pNow[0],y:pNow[1],r:size+10,cursor:'pointer',color:n.color,prio:12,label:`${String(i+1).padStart(2,'0')} · ${n.full||n.name}`,valueText:n.spec?`${n.path} · ${n.spec}`:`Live level ${Math.round(n.level*100)}%`,hint:isFoc?'Tap to clear solo':`Live ${Math.round(n.level*100)}% · Tap to inspect stage`});
     const isDense=N>=8;
     const above4D=isDense&&i%2===0;
     const lblY=above4D?pNow[1]-(compact?20:26):pNow[1]+(compact?24:31);
     if(isDense&&!compact)path([[pNow[0],pNow[1]+(above4D?-size-2:size+2)],[pNow[0],lblY+(above4D?6:-9)]],rgba(n.color,0.42*dim),0.8,1);
     label(n.name,pNow[0],lblY,isFoc?'#ffffff':muted,'center',compact?8:9.2,isFoc?'700':'600');
     if(isFoc&&!compact){
      const hasSpec=Boolean(n.spec);
      const cw=hasSpec?176:98,ch=hasSpec?54:38,bx=clamp(pNow[0]-cw/2,12,W-cw-12),by=clamp(pNow[1]-size-ch-26,42,H-100);
      q.save();
      q.fillStyle='rgba(7,13,26,0.92)';q.strokeStyle=rgba(n.color,0.88);q.lineWidth=1.1;
      q.beginPath();q.roundRect(bx,by,cw,ch,6);q.fill();q.stroke();
      q.restore();
      const midY=by+(hasSpec?36:24);
      const mw=Array.from({length:24},(_,k0)=>{
       const u=k0/23;
       let sy=Math.sin(u*tau*2+t*3.2+i)*n.level;
       if(n.sig==='center')sy=Math.sin(u*tau*2+t*2.6)*0.72*Math.sin(u*Math.PI);
       else if(n.sig==='comp')sy=clamp(Math.sin(u*tau*2.5+t*3)*1.45,-0.52,0.52);
       else if(n.sig==='reverb')sy=Math.exp(-u*4.2)*Math.sin(u*tau*6+t*2.2);
       else if(n.sig==='fft-wide')sy=Math.exp(-Math.pow((u-0.5)*3.4,2))*1.12-0.38;
       else if(n.sig==='geq')sy=[0.10,-0.28,-0.38,0.22,0.48,0.56,0.32,0.16][Math.min(7,Math.floor(u*8))];
       else if(n.sig==='mackie')sy=-0.22+0.92/(1+Math.exp(-(u-0.55)*9));
       else if(n.sig==='rumble')sy=u<0.26?-0.78+u*3.2:0.12+0.06*Math.sin(u*tau*2);
       else if(n.sig==='hiss')sy=u>0.66?0.20-(u-0.66)*2.4:0.20+0.08*Math.sin(u*tau*3+t);
       else if(n.sig==='norm')sy=Math.sin(u*tau*2+t*2.5)*0.70;
       else if(n.sig==='limit')sy=clamp(Math.sin(u*tau*2.5+t*3)*1.75,-0.54,0.54);
       return [bx+7+u*(cw-14),midY-sy*10];
      });
      if(n.sig==='center'||n.sig==='norm'||n.sig==='limit'){
       const rail=n.sig==='center'?0:n.sig==='norm'?7:5.5;
       path([[bx+7,midY-rail],[bx+cw-7,midY-rail]],rgba(ink,0.45),0.8,1,{dash:[3,3]});
       if(rail>0)path([[bx+7,midY+rail],[bx+cw-7,midY+rail]],rgba(ink,0.45),0.8,1,{dash:[3,3]});
      }
      laserPath(mw,n.color,1.4,0.95);
      label(`${(n.full||n.name).toUpperCase()} · ${Math.round(n.level*100)}%`,bx+7,by+12,n.color,'left',7.5,'700');
      if(hasSpec)label(n.spec,bx+7,by+22,'#d8e6f8','left',7.2,'500');
     }
    });
    if(focusIdx>=0&&f.nodes[focusIdx]&&!compact){
     const fn=f.nodes[focusIdx];
     const detail=fn.spec?` · ${fn.spec.toUpperCase()}`:'';
     drawHudBadge(`STAGE ${String(focusIdx+1).padStart(2,'0')} · ${(fn.full||fn.name).toUpperCase()}${detail} · ${Math.round(fn.level*100)}%`,14,44,fn.color,'#f0f6ff');
    }
   }else if(f.type==='lanes'){
    const N=f.lanes.length;
    f.lanes.forEach((lane,i)=>{
     const base=0.58-i*(1.16/Math.max(1,N-1)),z=0.45-i*0.30;
     const wNow=lerp(0.58,-0.58,i/Math.max(1,N-1));
     const isFoc=focusIdx===i;
     const dim=focusIdx>=0&&!isFoc?0.22:1;
     const high=[],low=[],echo=[];
     for(let j=0;j<=72;j++){
      const u=j/72,x=u*2-1,amp=lane.fn(u)*(0.56/N+0.12);
      high.push(at4(x,base+amp,z,wNow));
      low.push(at4(x,base-amp,z,wNow));
      echo.push(at4(x,base+amp*0.7,z,-wNow*0.8));
     }
     poly([...high,...low.slice().reverse()],rgba(lane.color,0.30*dim),null,0,0.95);
     path(echo,wColor(lane.color,0.7),1.0,0.36*dim);
     laserPath(high,lane.color,isFoc?2.2:1.5,0.94*dim);
     path(low,lane.color,1.0,0.65*dim);
     const pt=at4(-0.92,base+0.16,z,wNow);
     const midPt=at4(0,base,z,wNow);
     const lx=clamp(pt[0],14,W-84);
     label((isFoc?'● ':'')+lane.label,lx,pt[1]-4,isFoc?'#ffffff':lane.color,'left',compact?9:10.5,isFoc?'700':'600');
     addHit({id:'lane-4d-'+i,kind:'focus',index:i,x:midPt[0],y:midPt[1],r:28,cursor:'pointer',color:lane.color,prio:10,label:`Stem · ${lane.label}`,valueText:isFoc?'Solo locked':'Full beat',hint:isFoc?'Tap to show all stems':'Tap to solo stem'});
     addHit({id:'lane-lbl-4d-'+i,kind:'focus',index:i,x:lx+24,y:pt[1]-8,r:24,cursor:'pointer',color:lane.color,prio:11,label:`Stem · ${lane.label}`,valueText:isFoc?'Solo locked':'Full beat',hint:isFoc?'Tap to show all stems':'Tap to solo stem'});
    });
    for(let mi=0;mi<f.markers.length;mi++){
     const gxA=f.markers[mi]*2-1;
     const gxB=(f.takeMarkers?f.takeMarkers[mi]:f.markers[mi])*2-1;
     const pA=at4(gxA,0.58,0.45,0.58),pB=at4(gxB,-0.58,0.15,-0.58);
     laserPath([pA,pB],amberColor,1.4,0.90);
     glowNode(pA,3.4,cyan,0.95);
     if(mi===0&&s.model==='align'){
      drawControlHandle(pB,4.8,amberColor,{id:'align-4d',paramX:0,cursor:'ew-resize',label:s.controls[0].label,valueText:fmtCtrlVal(0),hint:'Drag sideways for pocket lock'});
     }else glowNode(pB,3.4,amberColor,0.95);
    }
    if(focusIdx>=0&&f.lanes[focusIdx]&&!compact){
     const fl=f.lanes[focusIdx];
     drawHudBadge(`SOLO · ${fl.label.toUpperCase()}`,14,44,fl.color,'#f0f6ff');
    }
   }else if(f.type==='tiles'){
    const isSpec=s.model==='spectrogram';
    const plasmaColor=(v)=>v>0.75?mixHex(cyan,'#ffffff',(v-0.75)*2.6):v>0.42?mixHex(purple,cyan,(v-0.42)/0.33):mixHex('#1d356b',purple,v/0.42);
    if(isSpec){
     const cols=f.cols||24,rows=f.rows||Math.max(1,Math.floor(f.chunks.length/cols));
     const grid4=[];
     for(let r=0;r<rows;r++){
      const row=[];
      const wRow=lerp(-0.68,0.68,r/Math.max(1,rows-1));
      for(let c0=0;c0<cols;c0++){
       const b=f.chunks[r*cols+c0];
       if(!b)continue;
       const x=b.x*2-1,z=b.y*1.4-0.7,yVal=-0.62+b.z*1.12;
       row.push({pt:at4(x,yVal,z,wRow),alpha:clamp(b.alpha)});
      }
      grid4.push(row);
     }
     for(let r=0;r<grid4.length;r++){
      const row=grid4[r];
      if(!row.length)continue;
      if(r<grid4.length-1&&grid4[r+1].length===row.length){
       const rn=grid4[r+1];
       for(let c0=0;c0<row.length-1;c0++){
        const avgA=(row[c0].alpha+row[c0+1].alpha+rn[c0].alpha+rn[c0+1].alpha)*0.25;
        const col=plasmaColor(avgA);
        poly([row[c0].pt,row[c0+1].pt,rn[c0+1].pt,rn[c0].pt],rgba(col,0.18+avgA*0.50),rgba(col,0.42),0.55,1);
       }
      }
      const maxA=Math.max(...row.map(c0=>c0.alpha));
      laserPath(row.map(c0=>c0.pt),plasmaColor(maxA),1.25,0.52+maxA*0.48);
     }
    }else{
     const proj=f.chunks.map((b,i)=>{
      const x=b.x*2-1,y=b.y*1.4-0.7,z=b.z*0.9,w=((b.phase??rnd(i+77))*2-1)*0.68;
      return {b,x,y,z,w,pt:at4(x,y,z,w),echo:at4(x,y,z,-w*0.5)};
     }).sort((a,b)=>a.pt[3]-b.pt[3]);
     for(let i=0;i<proj.length;i++){
      const p0=proj[i];
      path([p0.echo,p0.pt],wColor(p0.b.color,0.6),0.7,0.26);
      for(let j=i+1;j<Math.min(proj.length,i+5);j++){
       const p1=proj[j];
       const d2=(p0.x-p1.x)**2+(p0.y-p1.y)**2+(p0.z-p1.z)**2+(p0.w-p1.w)**2;
       if(d2<0.42)path([p0.pt,p1.pt],ink,0.75,0.24);
      }
      const col=wColor(p0.b.color,clamp((0.7-p0.w)/1.4));
      glowNode(p0.pt,2.8+p0.b.alpha*3.6,col,0.92);
     }
    }
    drawControlHandle(at4(-0.35,0.20,0,0.48),4.8,cyan,{id:'tile-4d-0',paramY:0,cursor:'ns-resize',label:s.controls[0].label,valueText:fmtCtrlVal(0),hint:'Drag up or down to tweak'});
    drawControlHandle(at4(0.35,0.20,0,0.48),4.8,magenta,{id:'tile-4d-1',paramY:1,cursor:'ns-resize',label:s.controls[1].label,valueText:fmtCtrlVal(1),hint:'Drag up or down to tweak'});
   }else if(f.type==='dial'){
    const isPhase=s.model==='phase';
    const cNow=at4(0,0,0,0.45),cPast=at4(0,0,0,-0.55);
    const activeCol=isPhase?corrColor(f.amount):(Math.abs(f.amount)<0.10?mint:ink);

    for(let k=0;k<5;k++){
     const u=k/4,wVal=lerp(-0.70,0.70,u);
     const rRing=0.76-Math.abs(wVal)*0.16;
     const ringPts=Array.from({length:73},(_,i)=>{
      const a=i/72*tau;
      return at4(Math.sin(a)*rRing,Math.cos(a)*rRing,Math.sin(a*2+wA)*0.12,wVal);
     });
     const col=wColor(activeCol,1-u);
     if(k===activeSliceIdx)laserPath(ringPts,activeCol,2.2,0.94);
     else path(ringPts,col,1.1+u*0.9,(0.26+u*0.45)*(wSlice>=0?0.3:1));
    }

    for(let m=0;m<4;m++){
     const phi=m*Math.PI*0.25+t*(isPhase?0.35:f.amount*2.2);
     const loopPts=Array.from({length:57},(_,i)=>{
      const a=i/56*tau;
      return at4(Math.cos(a)*0.76*Math.cos(phi),Math.cos(a)*0.76*Math.sin(phi),Math.sin(a)*0.22,Math.sin(a)*0.70);
     });
     path(loopPts,m%2?purple:cyan,0.95,0.34);
    }

    const needleTips=epochList.map(ep=>{
     const ang=ep.frame.amount*1.38;
     return at4(Math.sin(ang)*0.72,Math.cos(ang)*0.72,0.12,ep.w);
    });
    const needleBases=epochList.map(ep=>at4(0,0,0,ep.w));
    poly([...needleTips,...needleBases.slice().reverse()],rgba(activeCol,0.22),null,0,0.95);
    laserPath(needleTips,magenta,1.5,0.85);

    const tipNow=needleTips[activeSliceIdx]||needleTips[needleTips.length-1];
    laserPath([cPast,cNow],purple,1.1,0.5,{dash:[3,4]});
    laserPath([cNow,tipNow],activeCol,2.8,0.98);
    drawControlHandle(tipNow,5.8,activeCol,{id:'dial-tip-4d',kind:'dial',paramX:isPhase?0:1,cursor:'move',label:isPhase?s.controls[0].label:s.controls[1].label,valueText:f.readout,hint:'Drag needle sideways'});
    glowNode(cNow,3.4,ink,0.95);

    if(!isPhase&&f.noteLabel)label(f.noteLabel,cNow[0],cNow[1]-(compact?36:44),ink,'center',compact?10:12,'600');
    label(f.readout,cNow[0],cNow[1]+(compact?36:44),activeCol,'center',compact?16:21,'700');
    label(f.subLabel||(isPhase?'PHASE LOCK':'4D STROBE GYRO'),cNow[0],cNow[1]+(compact?52:62),muted,'center',9,'600');
   }else if(f.type==='scores'){
    const refPt=at4(0,0,0,0.55);
    glowNode(refPt,5.2,'#ffffff',0.98);
    label('REF',refPt[0],refPt[1]-12,'#ffffff','center',9,'700');
    for(const [i,n] of f.rows.entries()){
     const [ft,tn,tx0]=n.feats||[0.6,0.6,0.6];
     const isFoc=focusIdx===i;
     const dim=focusIdx>=0&&!isFoc?0.26:1;
     const px=(ft-0.5)*1.55,py=(tn-0.5)*1.25,pz=(tx0-0.5)*1.45,pw=lerp(-0.62,0.62,n.score);
     const pCand=at4(px,py,pz,pw);
     const pPast=at4(px,py,pz,-0.62);
     laserPath([refPt,pCand],n.color,isFoc?2.8:1.8,0.85*dim);
     path([pPast,pCand],n.color,1.0,0.36*dim,{dash:[3,4]});
     glowNode(pCand,(4.0+n.score*3.6)*(isFoc?1.3:1),n.color,dim);
     addHit({id:'score-4d-'+i,kind:'focus',index:i,x:pCand[0],y:pCand[1],r:22,cursor:'pointer',color:n.color,prio:12,label:`${n.name} · ${Math.round(n.score*100)}%`,valueText:`Timing ${Math.round(ft*100)}% · Tone ${Math.round(tn*100)}%`,hint:isFoc?'Tap to show all flips':'Tap to check vibe match'});
     label(`${n.name}  ${Math.round(n.score*100)}%`,clamp(pCand[0]+10,14,W-125),pCand[1]+4,isFoc?'#ffffff':n.color,'left',compact?9:10.5,isFoc?'700':'600');
    }
    if(focusIdx>=0&&f.rows[focusIdx]&&!compact){
     const fn=f.rows[focusIdx], ft=fn.feats||[0.5,0.5,0.5];
     drawHudBadge(`${fn.name.toUpperCase()} · TM ${Math.round(ft[0]*100)}% · TN ${Math.round(ft[1]*100)}% · TX ${Math.round(ft[2]*100)}%`,14,44,fn.color,'#f0f6ff');
    }
   }

   // 5 Clickable 4D W-Spine Gem Selectors along right hyper-axis rail
   if(!compact&&epochList.length>=2){
    const railX=W-24, railTop=74, railBot=Math.max(railTop+110,H-114);
    path([[railX,railTop],[railX,railBot]],rgba(magenta,0.45),1.2,0.8);
    label('W',railX,railTop-14,magenta,'center',9,'700');
    epochList.forEach((ep,idx)=>{
     const gy=lerp(railBot,railTop,idx/Math.max(1,epochList.length-1));
     const isSel=wSlice===idx;
     const isAll=wSlice<0;
     const col=isSel?'#ffffff':wColor(ink,ep.age);
     addHit({id:'wslice-'+idx,kind:'wslice',index:idx,x:railX,y:gy,r:16,cursor:'pointer',color:magenta,prio:20,label:`4D Slice W${idx+1}`,valueText:(f.axes4D?.[3]||'W axis')+(idx===epochList.length-1?' (Live)':''),hint:isSel?'Tap to show all slices':'Tap to isolate this slice'});
     q.save();
     q.translate(railX,gy);
     q.rotate(Math.PI/4);
     const sz=isSel?6.5:isAll?4.8:3.8;
     q.fillStyle=isSel?'#ffffff':rgba(col,isAll?0.85:0.35);
     q.strokeStyle=isSel?cyan:rgba(magenta,0.85);
     q.lineWidth=isSel?1.8:1.1;
     q.fillRect(-sz,-sz,sz*2,sz*2);
     q.strokeRect(-sz,-sz,sz*2,sz*2);
     q.restore();
     label('W'+(idx+1),railX-14,gy+3,isSel?'#ffffff':rgba(muted,0.75),'right',8,isSel?'700':'500');
    });
   }

   drawCornerBrackets(10,36,W-10,H-36,10,magenta,0.38);
   label(s.axis[0],left,H-14,muted,'left',compact?9:10);
   label(s.axis[1],right,H-14,muted,'right',compact?9:10);
   if(!compact){
    label(s.axis[2],cx,24,ink,'center',11,'600');
    const wNorm=((wA%(tau))+tau)%tau;
    const axStr=(f.axes4D||['X','Y','Z','W']).join(' · ');
    const sliceTag=wSlice>=0?` · W${wSlice+1}`:'';
    label(`4D (${wPlane.toUpperCase()}${sliceTag}): ${axStr} · θw ${wNorm.toFixed(2)}`,cx,H-14,rgba(magenta,0.92),'center',9,'600');
   }
   drawHoverOverlay();
   drawKnobSyncOverlay();
  }

  function drawKnobSyncOverlay(){
   const sb=state.syncBadge;
   if(!sb)return;
   const remain=sb.until-performance.now();
   if(remain<=0)return;
   const alpha=clamp(remain/320,0,1);
   const txt=`DESK SYNC · ${sb.label.toUpperCase()}  ${sb.text}  [${state.mode.toUpperCase()}]`;
   q.save();
   q.globalAlpha=alpha;
   q.font='700 10px ui-monospace,SFMono-Regular,Consolas,monospace';
   const tw=q.measureText(txt).width;
   const bw=Math.min(W-24,tw+24), bh=26;
   const bx=Math.round((W-bw)/2), by=36;
   q.fillStyle='rgba(7,13,25,0.90)';
   q.strokeStyle=rgba(ink,0.72);
   q.lineWidth=1;
   q.beginPath();q.roundRect(bx,by,bw,bh,6);q.fill();q.stroke();
   q.fillStyle=rgba(ink,0.28);
   q.fillRect(bx+6,by+bh-4,Math.max(4,(bw-12)*clamp(sb.pct,0,1)),2);
   q.fillStyle='#eef6ff';
   q.textAlign='center';
   q.fillText(txt,W/2,by+16);
   q.restore();
  }

  function renderCymaticsView(){
   const dom=f.peaks?.[0]||{noteName:'A3',centsOffset:0,frequencyHz:220,modeN:3.2,modeM:2.4,modeP:2.1,amplitude:.5};
   const shape=state.cymShape||'circle', med=state.cymMedium||'water', fdMode=state.cymFourD||'hypersphere-slice';
   const cScale=Math.min(W,H)*0.34*(state.zoom||1)*(f.chamberZoom||1);

   if(!isCymGL){
    // High-fidelity Canvas 2D fallback when WebGL2 is unavailable
    const nM=dom.modeN||3.2, mM=dom.modeM||2.4, sharp=f.nodalSharpness??.68;
    const wVal=f.wCoordinate??0;
    const medInk=med==='sand'?'#d8e6f5':med==='water'?cyan:'#f8a048';
    const medAlt=med==='sand'?cyan:med==='water'?mint:coral;
    if(is4&&fdMode==='spacetime-tunnel'){
     for(let r=14;r>=1;r--){
      const frac=r/14, rad=cScale*(0.16+frac*1.12);
      const waveAmp=0.14*Math.cos(t*1.6+frac*4+wVal*Math.PI)*(0.45+f.harmonicMix*0.55);
      const pts=[];
      for(let a0=0;a0<=72;a0++){
       const th=(a0/72)*tau;
       const rip=1+waveAmp*Math.cos(Math.round(nM)*th);
       pts.push([cx+Math.cos(th)*rad*rip,cy+Math.sin(th)*rad*rip]);
      }
      path(pts,r%2?medInk:medAlt,1.2+(1-frac)*1.4,0.22+frac*0.58);
     }
    }else if(is3||is4){
     const rings=is4?9:7;
     for(let k0=0;k0<rings;k0++){
      const u=k0/(rings-1), ang=(u-0.5)*Math.PI;
      const zOff=Math.sin(ang)*0.72, rRing=Math.cos(ang)*0.82*(f.chamberZoom||1);
      const timePulse=0.68+0.32*Math.cos(wVal*Math.PI+t*(0.9+u*.4));
      const pts=[];
      for(let j=0;j<=64;j++){
       const th=(j/64)*tau;
       const mod=1+0.16*Math.cos(Math.round(nM)*th)*Math.cos(mM*ang)*timePulse;
       const px=Math.cos(th)*rRing*mod, py=Math.sin(th)*rRing*mod;
       pts.push(is4?at4(px,py,zOff,lerp(-0.55,0.55,u)):at(px,py,zOff));
      }
      laserPath(pts,k0%2?medInk:medAlt,1.35+sharp*0.9,0.52+0.42*(1-Math.abs(u-.5)));
     }
    }else{
     if(shape==='square'){
      const side=cScale*1.72;
      q.strokeStyle=rgba(medInk,0.45);q.lineWidth=1.5;
      q.strokeRect(cx-side/2,cy-side/2,side,side);
      const gridN=22;
      for(let ix=0;ix<=gridN;ix++){
       for(let iy=0;iy<=gridN;iy++){
        const gx=(ix/gridN)*2-1, gy=(iy/gridN)*2-1;
        const val=Math.cos(nM*Math.PI*gx)*Math.cos(mM*Math.PI*gy)-Math.cos(mM*Math.PI*gx)*Math.cos(nM*Math.PI*gy)*Math.cos(wVal*Math.PI);
        const nodal=Math.exp(-Math.abs(val)*(4+sharp*10));
        if(nodal>0.18)dot([cx+gx*side*0.48,cy+gy*side*0.48],1.5+nodal*3.2,val>=0?medInk:medAlt,nodal*0.9);
       }
      }
     }else{
      path(Array.from({length:73},(_,i)=>[cx+Math.cos(i/72*tau)*cScale,cy+Math.sin(i/72*tau)*cScale]),rgba(medInk,0.55),1.6,0.85);
      for(let ringIdx=1;ringIdx<=6;ringIdx++){
       const r0=(ringIdx/6)*cScale*0.94;
       const breath=0.62+0.38*Math.cos(t*1.2+ringIdx*0.55);
       const pts=[];
       for(let i=0;i<=80;i++){
        const th=(i/80)*tau;
        const disp=Math.cos(Math.round(nM)*th)*Math.sin(mM*ringIdx*0.85+wVal*2)*breath*cScale*0.09*(0.4+f.rms*0.8);
        pts.push([cx+Math.cos(th)*(r0+disp),cy+Math.sin(th)*(r0+disp)]);
       }
       laserPath(pts,ringIdx%2?medInk:medAlt,1.2+sharp*1.2,0.72);
      }
     }
    }
   }

   // Studio 285 Acoustic Telemetry HUD (overlaid cleanly on both WebGL2 and Canvas 2D fallback)
   const cardW=compact?164:204, cardH=compact?88:106;
   const cardX=W-cardW-10, cardY=36;
   q.save();
   q.fillStyle='rgba(6,11,22,0.80)';
   q.strokeStyle=rgba(ink,0.48);
   q.lineWidth=1;
   q.beginPath();q.roundRect(cardX,cardY,cardW,cardH,8);q.fill();q.stroke();
   q.restore();

   const centsStr=(dom.centsOffset>=0?'+':'')+dom.centsOffset+'¢';
   label(dom.noteName||'—',cardX+10,cardY+22,'#ffffff','left',compact?15:18,'700');
   label(dom.noteName?`${dom.frequencyHz.toFixed(1)} Hz  ${centsStr}`:"No peak",cardX+cardW-10,cardY+20,ink,'right',compact?8.5:9.5,'600');
   label(`MODES  N ${dom.modeN.toFixed(1)} · M ${dom.modeM.toFixed(1)} · P ${dom.modeP.toFixed(1)}`,cardX+10,cardY+42,muted,'left',compact?8:9,'600');
   label(`LVL ${(f.dbFS??-18).toFixed(1)} dB  ·  COH ${(f.stereoCoherence??1).toFixed(2)}`,cardX+10,cardY+58,'#dceaff','left',compact?8:9,'500');
   const shapeTag=shape.toUpperCase(), medTag=med.toUpperCase(), modeTag=is4?(fdMode==='spacetime-tunnel'?'4D TUNNEL':'4D HYPER'):is3?'3D CHAMBER':'2D PLATE';
   label(`${modeTag} · ${shapeTag} · ${medTag}`,cardX+10,cardY+75,cyan,'left',compact?7.5:8.5,'700');
   if(!compact){
    label(`4D W ${(f.wCoordinate??0)>=0?'+':''}${(f.wCoordinate??0).toFixed(2)}  ·  ${isCymGL?'WEBGL2':'CANVAS 2D'}`,cardX+10,cardY+93,magenta,'left',8.5,'600');
   }

   // Live 4-band vertical energy meters (top-left below mode badge, balanced opposite telemetry card)
   const bX=16, bY=44, bW=16, bGap=7, bH=46;
   const bands=[['SUB',f.subBass??.3,cyan],['LOW',f.lowMid??.4,mint],['MID',f.highMid??.5,amberColor],['AIR',f.air??.3,magenta]];
   q.save();
   q.fillStyle='rgba(6,11,22,0.78)';
   q.strokeStyle=rgba(ink,0.38);
   q.lineWidth=1;
   q.beginPath();q.roundRect(bX-6,bY-8,bands.length*(bW+bGap)+5,bH+26,7);q.fill();q.stroke();
   bands.forEach(([nm,val,colB],idx)=>{
    const x=bX+idx*(bW+bGap);
    q.fillStyle='rgba(18,30,52,0.9)';
    q.fillRect(x,bY,bW,bH);
    const fillH=Math.max(2,bH*clamp(val,0,1));
    q.fillStyle=colB;
    q.fillRect(x,bY+bH-fillH,bW,fillH);
    label(nm,x+bW/2,bY+bH+12,muted,'center',7.5,'600');
   });
   q.restore();

   drawCornerBrackets(10,36,W-10,H-36,10,is4?magenta:ink,0.38);
   drawHoverOverlay();
   drawKnobSyncOverlay();
  }

  if(f.type==='cymatics'){
   renderCymaticsView();
   canvas.dataset.drawn=s.model+':'+state.mode+':'+(isCymGL?'gl':'2d');
   canvas.dataset.key=String(round(state.yaw))+','+String(round(state.pitch))+':'+(state.cymShape||'circle')+':'+(state.cymMedium||'water')+':'+(state.cymFourD||'hypersphere-slice');
   return;
  }

  if(is4){
   render4D();
   canvas.dataset.drawn=s.model+':'+state.mode;
   canvas.dataset.key=String(round(state.yaw))+','+String(round(state.pitch))+':'+(state.compare?1:0)+':'+wPlane+':'+wSlice;
   return;
  }

  backdrop();

  const barBox=(x,y,z,width,height,depth,color,opacity,opts={})=>{
   const h=Math.max(0.015,height);
   const peakH=opts.peakHeight!=null?Math.max(h+0.04,opts.peakHeight):h+0.065;
   if(!is3){
    const p0=at(x-width/2,y,z),p1=at(x+width/2,y+h,z);
    const bx=p0[0],by=p1[1],bw=Math.max(2,p1[0]-p0[0]),bh=Math.max(2,p0[1]-p1[1]);
    q.save();
    q.globalAlpha=clamp(opacity,0,1);
    const g=q.createLinearGradient(0,by,0,p0[1]);
    g.addColorStop(0,mixHex(color,'#ffffff',0.28));
    g.addColorStop(0.25,color);
    g.addColorStop(1,rgba(color,0.16));
    q.fillStyle=g;
    q.fillRect(bx,by,bw,bh);

    q.fillStyle='rgba(6,11,22,0.42)';
    for(let sy=by+4;sy<p0[1]-2;sy+=5)q.fillRect(bx,sy,bw,1.4);

    q.fillStyle=rgba(color,0.32);
    q.fillRect(bx-1,by-4,bw+2,6);
    q.fillStyle=mixHex(color,'#ffffff',0.85);
    q.fillRect(bx,by-1.5,bw,2.4);
    if(opts.peak){
     const pkY=at(x,y+peakH,z)[1];
     q.fillStyle=mixHex(color,'#ffffff',0.65);
     q.fillRect(bx,pkY-1,bw,2);
    }

    const refH=Math.min(20,bh*0.25);
    const rg=q.createLinearGradient(0,p0[1]+1,0,p0[1]+1+refH);
    rg.addColorStop(0,rgba(color,0.22));
    rg.addColorStop(1,'rgba(0,0,0,0)');
    q.fillStyle=rg;
    q.fillRect(bx,p0[1]+1,bw,refH);
    q.restore();
    return;
   }

   const l=x-width/2,r=x+width/2,zz=z+depth/2,zb=z-depth/2,top=y+h;

   if(opts.reflect!==false){
    const refDepth=Math.min(0.32,h*0.32);
    const refPoly=[at(l,floorY,zz),at(r,floorY,zz),at(r,floorY-refDepth,zz),at(l,floorY-refDepth,zz)];
    const refG=q.createLinearGradient(0,at(x,floorY,zz)[1],0,at(x,floorY-refDepth,zz)[1]);
    refG.addColorStop(0,rgba(color,0.22*opacity));
    refG.addColorStop(1,'rgba(0,0,0,0)');
    poly(refPoly,refG,null,0,1);
   }

   const frontZ=co>=0?zz:zb, backZ=co>=0?zb:zz, sideX=si>=0?l:r;
   const sidePts=[at(sideX,y,frontZ),at(sideX,y,backZ),at(sideX,top,backZ),at(sideX,top,frontZ)];
   const sideGrad=q.createLinearGradient(0,at(sideX,top,frontZ)[1],0,at(sideX,y,frontZ)[1]);
   sideGrad.addColorStop(0,rgba(color,0.45*opacity));
   sideGrad.addColorStop(1,rgba(color,0.08*opacity));
   poly(sidePts,sideGrad,rgba(color,0.42),0.7,opacity);

   const frontPts=[at(l,y,frontZ),at(r,y,frontZ),at(r,top,frontZ),at(l,top,frontZ)];
   const frontGrad=q.createLinearGradient(0,at(x,top,frontZ)[1],0,at(x,y,frontZ)[1]);
   frontGrad.addColorStop(0,rgba(color,0.68*opacity));
   frontGrad.addColorStop(0.55,rgba(color,0.28*opacity));
   frontGrad.addColorStop(1,rgba(color,0.06*opacity));
   poly(frontPts,frontGrad,rgba(color,0.65),0.85,opacity);

   const topPts=[at(l,top,zz),at(r,top,zz),at(r,top,zb),at(l,top,zb)];
   poly(topPts,mixHex(color,'#ffffff',0.48),mixHex(color,'#ffffff',0.85),1,opacity);

   if(opts.peak){
    const pk=y+peakH;
    const pkPts=[at(l,pk,zz),at(r,pk,zz),at(r,pk,zb),at(l,pk,zb)];
    poly(pkPts,rgba(color,0.48),mixHex(color,'#ffffff',0.9),0.9,opacity*0.92,{blend:'lighter'});
   }
  };

  const probeReadouts=[];

  if(f.type==='paths'){
   if(f.mid!==undefined){
    const y=Y(f.mid);
    path([at(-1,y,0.05),at(1,y,0.05)],ink,1,0.30,{dash:[6,6]});
   }

   for(const v of f.bands??[]){
    const bx=v*2-1;
    path([at(bx,-0.92,0.19),at(bx,0.92,0.19)],purple,1,0.46,{dash:[4,5]});
    if(is3)glowNode(at(bx,floorY,0.19),2.2,purple,0.65);
   }

   for(const v of f.markers??[]){
    const g=v*2-1, hw=0.032;
    if(is3){
     const colPts=[at(g-hw,floorY,-0.25),at(g+hw,floorY,-0.25),at(g+hw,0.85,-0.25),at(g-hw,0.85,-0.25)];
     const mg=q.createLinearGradient(0,at(g,0.85,-0.25)[1],0,at(g,floorY,-0.25)[1]);
     mg.addColorStop(0,'rgba(255,148,162,0.22)');
     mg.addColorStop(0.5,'rgba(255,148,162,0.09)');
     mg.addColorStop(1,'rgba(255,148,162,0.02)');
     poly(colPts,mg,'rgba(255,156,170,0.45)',0.9,0.9);
     path([at(g-hw,floorY,0.35),at(g+hw,floorY,0.35)],'#ff9aa8',1.6,0.7);
    }else{
     const mPts=[at(g-hw,-0.95),at(g+hw,-0.95),at(g+hw,0.95),at(g-hw,0.95)];
     poly(mPts,'rgba(255,150,166,0.12)','rgba(255,150,166,0.45)',1,0.9);
    }
   }

   // Coupled Minimum-Phase Shift ribbon in 3D backplane for EQ/Filters + Explode tie-rods
   if(is3&&typeof f.phaseFn==='function'){
    const phPts=Array.from({length:65},(_,i)=>{const u=i/64;return at(u*2-1,f.phaseFn(u)*0.58,-0.78);});
    laserPath(phPts,magenta,expAmt>0.1?1.5:1.1,expAmt>0.1?0.72:0.42,{dash:expAmt>0.1?false:[4,5]});
    if(expAmt>0.08&&f.arr.length){
     const solid=f.arr.filter(l=>!l.dash);
     const main=solid[solid.length-1]||f.arr[0];
     for(let k0=0;k0<=8;k0++){
      const u=k0/8;
      path([at(u*2-1,Y(main.fn(u))*0.84,main.z),at(u*2-1,f.phaseFn(u)*0.58,-0.78)],magenta,0.75,expAmt*0.36,{dash:[3,4]});
     }
     if(!compact){
      const phLbl=at(-0.96,f.phaseFn(0.02)*0.58+0.12,-0.78);
      label('PHASE',phLbl[0],phLbl[1],magenta,'left',8.5,'700');
     }
    }
   }

   if(is3&&f.dspKind==='shaper'&&f.harmonics){
    f.harmonics.forEach((amp,hi)=>{
     const hx=-0.72+hi*0.24;
     barBox(hx,floorY,-0.72,0.11,amp*1.15,0.11,hi%2?magenta:cyan,0.78,{reflect:false});
    });
   }

   if(is3&&f.dspKind==='comp'&&typeof f.grHistory==='function'){
    const grSteps=32;
    const grTop=[],grBot=[];
    for(let i=0;i<=grSteps;i++){
     const u=i/grSteps,zPos=lerp(-0.78,0.68,u);
     const gr=f.grHistory(u);
     grTop.push(at(0.86,0.72,zPos));
     grBot.push(at(0.86,0.72-gr*1.25,zPos));
    }
    poly([...grTop,...grBot.slice().reverse()],rgba(coral,0.28),rgba(coral,0.65),0.9,0.92);
    laserPath(grBot,coral,1.6,0.92);
   }

   let arr=is3?[...f.arr].sort((a,b)=>(a.z-b.z)*(co>=0?1:-1)):f.arr.slice(0,f.frontOnly??f.arr.length);

   if(!is3&&arr.length>=2&&arr[0].dash&&!arr[1].dash){
    const refL=arr[0], mainL=arr[1];
    const steps=Math.min(refL.steps,mainL.steps,110);
    const topPts=[],botPts=[];
    for(let i=0;i<=steps;i++){
     const u=i/steps;
     topPts.push(at(u*2-1,Y(mainL.fn(u))));
     botPts.push(at(u*2-1,Y(refL.fn(u))));
    }
    const dGrad=q.createLinearGradient(0,y0,0,y1);
    dGrad.addColorStop(0,rgba(mainL.color,0.28));
    dGrad.addColorStop(0.5,rgba(mainL.color,0.12));
    dGrad.addColorStop(1,rgba(purple,0.18));
    poly([...topPts,...botPts.reverse()],dGrad,null,0,0.95);
   }

   const solidLayers=arr.filter(l=>!l.dash);
   if(is3&&solidLayers.length>=3){
    const meshSteps=28;
    for(let idx=0;idx<solidLayers.length-1;idx++){
     const lA=solidLayers[idx],lB=solidLayers[idx+1];
     const alphaBase=clamp((lA.alpha??0.85)*0.22,0.05,0.24);
     const rowA=[],rowB=[];
     for(let i=0;i<=meshSteps;i++){
      const u=i/meshSteps;
      rowA.push(at(u*2-1,Y(lA.fn(u))*0.84,lA.z));
      rowB.push(at(u*2-1,Y(lB.fn(u))*0.84,lB.z));
     }
     poly([...rowA,...rowB.slice().reverse()],rgba(lB.color,alphaBase),null,0,1);
     q.save();
     q.strokeStyle=rgba(lB.color,alphaBase*1.35);
     q.lineWidth=0.65;
     q.beginPath();
     for(let i=0;i<=meshSteps;i+=2){
      q.moveTo(rowA[i][0],rowA[i][1]);
      q.lineTo(rowB[i][0],rowB[i][1]);
     }
     q.stroke();
     q.restore();
    }
   }

   const primaryLayer=solidLayers[solidLayers.length-1]||arr[arr.length-1];

   for(const l of arr){
    const steps=f.steps||l.steps||96;
    const rawPts=Array.from({length:steps+1},(_,i)=>{
     const u=i/steps;
     const val=l.fn(u);
     return {u,val,yNorm:Y(val)*(is3?0.84:1)};
    });
    const pts=rawPts.map(pt=>at(pt.u*2-1,pt.yNorm,l.z));
    const layerAlpha=l.alpha??(l.dash?0.62:0.98);

    if(!l.dash&&is3){
     const refPts=rawPts.map(pt=>at(pt.u*2-1,floorY-(pt.yNorm-floorY)*0.24,l.z));
     path(refPts,rgba(l.color,0.24),1.4,layerAlpha*0.55);

     const floorEnd=at(1,floorY,l.z),floorStart=at(-1,floorY,l.z);
     const curtG=q.createLinearGradient(0,y0,0,at(0,floorY,l.z)[1]);
     curtG.addColorStop(0,rgba(l.color,0.26*layerAlpha));
     curtG.addColorStop(0.65,rgba(l.color,0.08*layerAlpha));
     curtG.addColorStop(1,'rgba(0,0,0,0)');
     poly([...pts,floorEnd,floorStart],curtG,null,0,1);

     if(solidLayers.length<=2){
      q.save();
      q.strokeStyle=rgba(l.color,0.18*layerAlpha);
      q.lineWidth=0.65;
      q.beginPath();
      const stride=Math.max(4,Math.floor(steps/24));
      for(let i=0;i<=steps;i+=stride){
       const pTop=pts[i],pBot=at(rawPts[i].u*2-1,floorY,l.z);
       q.moveTo(pTop[0],pTop[1]);q.lineTo(pBot[0],pBot[1]);
      }
      q.stroke();
      q.restore();

      const dz=f.dspKind==='comp'||f.dspKind==='shaper'?0.28:0.11;
      const backRibbon=rawPts.map(pt=>at(pt.u*2-1,pt.yNorm,l.z-dz));
      poly([...pts,...backRibbon.slice().reverse()],rgba(l.color,0.20*layerAlpha),null,0,1);
      q.save();
      q.strokeStyle=rgba(l.color,0.28*layerAlpha);
      q.lineWidth=0.55;
      q.beginPath();
      for(let i=0;i<=steps;i+=stride){
       q.moveTo(pts[i][0],pts[i][1]);q.lineTo(backRibbon[i][0],backRibbon[i][1]);
      }
      q.stroke();
      q.restore();
      path(backRibbon,l.color,1.0,0.42*layerAlpha);
     }
     if(expAmt>0.25&&!compact&&l.label){
      const lp=pts[Math.floor(steps*0.04)];
      label(l.label.toUpperCase(),lp[0],lp[1]-8,l.color,'left',8,'700');
     }
    }else if(!l.dash&&!is3){
     const baseLineY=f.mid!==undefined?at(0,Y(f.mid))[1]:y1;
     const fillG=q.createLinearGradient(0,y0,0,y1);
     fillG.addColorStop(0,rgba(l.color,0.22*layerAlpha));
     fillG.addColorStop(0.6,rgba(l.color,0.07*layerAlpha));
     fillG.addColorStop(1,rgba(l.color,0.01));
     poly([...pts,[x1,baseLineY],[x0,baseLineY]],fillG,null,0,1);
    }

    if(l.dash){
     path(pts,l.color,1.2,layerAlpha,{dash:[5,5]});
    }else{
     laserPath(pts,l.color,is3?2.1:2.2,layerAlpha);
     if(l===primaryLayer&&f.dspKind!=='comp'&&f.dspKind!=='shaper'){
      for(const off of [0,0.5]){
       const pu=((t*(0.24+imp*0.35)+off)%1);
       const py=Y(l.fn(pu))*(is3?0.84:1);
       glowNode(at(pu*2-1,py,l.z),off===0?3.4:2.4,off===0?mixHex(l.color,'#ffffff',0.5):cyan,0.95);
      }
     }
    }

    // Register & draw interactive draggable handles on the primary solid curve (2D & 3D!)
    if(l===primaryLayer){
     const hList=buildPathHandles(l);
     for(const hd of hList){
      const ny=Y(l.fn(hd.u))*(is3?0.84:1);
      const np=at(hd.u*2-1,ny,l.z);
      if(is3){
       const fp=at(hd.u*2-1,floorY,l.z);
       path([np,fp],hd.color,1.0,0.42,{dash:[3,4]});
       const ringPts=Array.from({length:21},(_,k0)=>{const a=k0/20*tau;return at(hd.u*2-1+Math.cos(a)*0.06,floorY,l.z+Math.sin(a)*0.06);});
       path(ringPts,hd.color,0.95,0.52);
      }
      drawControlHandle(np,is3?4.5:4.8,hd.color,hd);
     }
    }

    const probeX=state.probe??state.hoverX;
    if(probeX!=null&&!is3){
     const pv=l.fn(probeX);
     const pp=at(probeX*2-1,Y(pv));
     probeReadouts.push({label:l.label,color:l.color,val:pv,pt:pp,dash:!!l.dash});
    }
   }

   if(f.dspKind==='comp'){
    const zPos=is3?0.32:0;
    const pIn=at(f.liveIn*2-1,Y(f.liveIn)*(is3?0.84:1),zPos);
    const pOut=at(f.liveIn*2-1,Y(f.liveOut)*(is3?0.84:1),zPos);
    if(f.grDb>0.2){
     laserPath([pIn,pOut],coral,2.6,0.96);
     glowNode(pIn,3.0,muted,0.8);
    }
    glowNode(pOut,5.2,amberColor,1);
    if(!compact){
     const grText=`GR  ${f.grDb>0.1?'-'+f.grDb.toFixed(1):'0.0'} dB  ·  ${f.ratio.toFixed(1)}:1`;
     drawHudBadge(grText,is3?14:x0+8,is3?44:y0+8,f.grDb>0.5?coral:ink,f.grDb>0.5?coral:ink);
     if(!is3&&typeof f.grHistory==='function'){
      const sx=x0+8,sy=y0+34,sw=116,sh=34;
      q.save();
      q.fillStyle='rgba(7,13,25,0.78)';q.strokeStyle=rgba(coral,0.38);q.lineWidth=1;
      q.beginPath();q.roundRect(sx,sy,sw,sh,5);q.fill();q.stroke();
      q.restore();
      const gPts=Array.from({length:28},(_,i)=>{const u=i/27;return [sx+4+u*(sw-8),sy+5+f.grHistory(u)*(sh-10)*1.8];});
      poly([[sx+4,sy+4],...gPts,[sx+sw-4,sy+4]],rgba(coral,0.22),null,0,1);
      path(gPts,coral,1.4,0.92);
      label('GR TRAIL',sx+6,sy+sh-4,rgba(muted,0.75),'left',7.5,'600');
     }
    }
   }

   if(f.dspKind==='shaper'){
    const zPos=is3?0.32:0;
    if(f.ceiling!=null){
     const cyTop=Y((f.ceiling+1)/2)*(is3?0.84:1);
     const cyBot=Y((1-f.ceiling)/2)*(is3?0.84:1);
     path([at(-1,cyTop,zPos),at(1,cyTop,zPos)],coral,1.25,0.75,{dash:[4,4]});
     path([at(-1,cyBot,zPos),at(1,cyBot,zPos)],coral,1.25,0.75,{dash:[4,4]});
    }
    const pLive=at(f.liveIn*2-1,Y(f.liveOut)*(is3?0.84:1),zPos);
    glowNode(pLive,5.0,amberColor,1);

    if(!is3&&!compact&&typeof f.waveOut==='function'){
     const wx=x0+8,wy=y0+8,ww=124,wh=52;
     q.save();
     q.fillStyle='rgba(7,13,25,0.84)';q.strokeStyle=rgba(ink,0.42);q.lineWidth=1;
     q.beginPath();q.roundRect(wx,wy,ww,wh,5);q.fill();q.stroke();
     q.restore();
     const wInPts=Array.from({length:36},(_,i)=>{const u=i/35;return [wx+6+u*(ww-12),wy+wh*0.64-f.waveIn(u)*(wh*0.25)];});
     const wOutPts=Array.from({length:36},(_,i)=>{const u=i/35;return [wx+6+u*(ww-12),wy+wh*0.64-f.waveOut(u)*(wh*0.25)];});
     path(wInPts,muted,1.0,0.45,{dash:[3,3]});
     laserPath(wOutPts,ink,1.5,0.95);
     label('WAVE SHAPE',wx+6,wy+11,rgba(muted,0.85),'left',7.5,'600');

     if(f.harmonics){
      const hx=x1-118,hy=y1-58,hw=110,hh=50;
      q.save();
      q.fillStyle='rgba(7,13,25,0.84)';q.strokeStyle=rgba(purple,0.45);q.lineWidth=1;
      q.beginPath();q.roundRect(hx,hy,hw,hh,5);q.fill();q.stroke();
      f.harmonics.forEach((amp,hi)=>{
       const bx=hx+9+hi*14,bh=amp*(hh-18);
       q.fillStyle=hi===0?ink:hi%2?magenta:cyan;
       q.fillRect(bx,hy+hh-12-bh,8,bh);
      });
      q.restore();
      label('H1..H7 HARMONICS',hx+6,hy+10,rgba(muted,0.82),'left',7.2,'600');
     }
    }
   }

   if(f.lufsReadout&&!compact)drawHudBadge(f.lufsReadout,is3?14:x0+8,is3?44:y0+8,cyan,'#eef5ff');
   if(f.dynReadout&&!compact)drawHudBadge(f.dynReadout,is3?14:x0+8,is3?44:y0+8,amberColor,amberColor);

   if(f.orbit){
    if(is3){
     const orbRing=Array.from({length:61},(_,i)=>{const a=i/60*tau;return at(Math.cos(a)*0.88,0.28,Math.sin(a)*0.72);});
     path(orbRing,ink,1,0.32,{dash:[4,6]});
     const panAng=f.orb*Math.PI*0.48;
     const ox=Math.sin(panAng)*0.88,oz=Math.cos(panAng)*0.72;
     const p=at(ox,0.28,oz),pFloor=at(ox,floorY,oz);
     path([p,pFloor],ink,1,0.45,{dash:[3,4]});
     laserPath([at(0,0.28,0),p],cyan,1.4,0.65);
     glowNode(p,6.2,ink,1);
     glowNode(pFloor,3.0,ink,0.55);
    }else if(!compact){
     const bx=cx-80,by=y0+12,bw=160;
     path([[bx,by],[bx+bw,by]],rgba(ink,0.38),4,0.8);
     const ox=lerp(bx,bx+bw,(f.orb+1)/2);
     glowNode([ox,by],4.8,ink,1);
     label('L',bx-12,by+3,muted,'right',9,'700');
     label('R',bx+bw+12,by+3,muted,'left',9,'700');
    }
   }
  }else if(f.type==='bars'){
   if(barPeaks.length!==f.arr.length)barPeaks=f.arr.map(b=>b.wet);
   else if(!state.paused){
    for(let i=0;i<f.arr.length;i++){
     const target=f.arr[i].wet;
     barPeaks[i]=target>=barPeaks[i]?target:Math.max(target,barPeaks[i]-dt*0.26);
    }
   }
   for(const cx0 of f.crossovers??[]){
    const gx=cx0*2-1;
    if(is3)path([at(gx,floorY,-0.55),at(gx,0.78,0.45)],amberColor,1.1,0.55,{dash:[4,5]});
    else path([at(gx,-0.95),at(gx,0.95)],amberColor,1.1,0.58,{dash:[4,5]});
   }
   const indexed=f.arr.map((b,i)=>({...b,peak:barPeaks[i]}));
   const ordered=is3?indexed.sort((a,b)=>((a.x-b.x)*(si>=0?-1:1))):indexed;
   const space=2/f.arr.length;
   for(const b of ordered){
    const x=2*b.x-1;
    const zone=b.x<0.33?0:b.x<0.67?1:2;
    const fDim=(focusIdx>=0&&focusIdx!==zone)?0.26:1;
    if(is3){
     barBox(x,floorY,-0.46,space*0.64,b.dry*1.12,0.26,muted,0.42*fDim,{reflect:false});
     barBox(x,floorY,0.26,space*0.76,b.wet*1.48,0.40,b.color,0.95*fDim,{peak:true,peakHeight:b.peak*1.48+0.055,reflect:true});
    }else{
     barBox(x,-0.92,0,space*0.76,b.wet*1.74,0,b.color,0.95*fDim,{peak:true,peakHeight:b.peak*1.74+0.045});
     const dryY=-0.92+b.dry*1.74;
     path([at(x-space*0.40,dryY),at(x+space*0.40,dryY)],'#dce9ff',1.6,0.72*fDim);
    }
   }
   [0.18,0.50,0.82].forEach((zu,zi)=>{
    if(!s.controls[zi])return;
    const near=f.arr[Math.min(f.arr.length-1,Math.floor(zu*f.arr.length))];
    const py=is3?(floorY+(near?.wet??0.5)*1.48+0.15):(-0.92+(near?.wet??0.5)*1.74+0.12);
    drawControlHandle(at(zu*2-1,py,is3?0.26:0),4.6,near?.color||ink,{id:'bar-zone-'+zi,kind:'focus-drag',index:zi,paramY:zi,cursor:'ns-resize',label:s.controls[zi].label,valueText:fmtCtrlVal(zi),hint:'Tap to solo, drag up or down'});
   });
   if(focusIdx>=0&&!compact&&s.controls[focusIdx])drawHudBadge(`ZONE SOLO · ${s.controls[focusIdx].label.toUpperCase()} · ${fmtCtrlVal(focusIdx)}`,is3?14:x0+8,is3?44:y0+8,ink,'#eef6ff');
  }else if(f.type==='cloud'){
   const rOuter=0.90;
   const ringXY=Array.from({length:81},(_,i)=>{const a=i/80*tau;return at(Math.cos(a)*rOuter,Math.sin(a)*rOuter,0);});
   const ringInner=Array.from({length:65},(_,i)=>{const a=i/64*tau;return at(Math.cos(a)*0.48,Math.sin(a)*0.48,0);});
   laserPath(ringXY,purple,1.3,0.72);
   path(ringInner,ink,0.85,0.28,{dash:[4,5]});

   if(is3){
    const ringXZ=Array.from({length:81},(_,i)=>{const a=i/80*tau;return at(Math.cos(a)*0.94,0,Math.sin(a)*0.94);});
    const ringYZ=Array.from({length:81},(_,i)=>{const a=i/80*tau;return at(0,Math.cos(a)*0.92,Math.sin(a)*0.92);});
    path(ringXZ,ink,1.1,0.48,{dash:[5,5]});
    path(ringYZ,purple,0.95,0.34,{dash:[3,6]});
    const flRing=Array.from({length:65},(_,i)=>{const a=i/64*tau;return at(Math.cos(a)*0.86,floorY,Math.sin(a)*0.86);});
    poly(flRing,rgba(ink,0.06),rgba(ink,0.26),0.9,0.8);
   }else{
    path([at(-0.68,-0.68),at(0.68,0.68)],ink,0.8,0.25,{dash:[4,5]});
    path([at(-0.68,0.68),at(0.68,-0.68)],ink,0.8,0.25,{dash:[4,5]});
    const pL=at(-0.74,0.76),pR=at(0.74,0.76),pM=at(0,0.96);
    label('L',pL[0],pL[1],muted,'center',10,'700');
    label('R',pR[0],pR[1],muted,'center',10,'700');
    label('+M',pM[0],pM[1]+10,rgba(ink,0.8),'center',9,'700');
   }
   path([at(-0.96,0,0),at(0.96,0,0)],muted,0.9,0.40);
   path([at(0,-0.96,0),at(0,0.96,0)],muted,0.9,0.40);

   const byColor=new Map();
   for(const z of f.points){
    if(!byColor.has(z.color))byColor.set(z.color,[]);
    byColor.get(z.color).push(z);
   }
   for(const [cCol,ptsRaw] of byColor.entries()){
    const trail=ptsRaw.slice(0,95).map(z=>at(z.x,z.y,z.z));
    path(trail,cCol,1.0,0.28,{blend:'lighter'});
   }

   const sorted=[...f.points].sort((a,b)=>at(a.x,a.y,a.z)[3]-at(b.x,b.y,b.z)[3]);
   for(let i=0;i<sorted.length;i++){
    const z=sorted[i];
    const point=at(z.x,z.y,z.z);
    const pr=(compact?1.5:2.2)*point[2];
    if(is3&&i%3===0){
     const fp=at(z.x,floorY,z.z);
     dot(fp,pr*0.75,z.color,z.alpha*0.18);
    }
    dot(point,pr*2.1,z.color,z.alpha*0.16,{blend:'lighter'});
    dot(point,pr,z.color,z.alpha*0.9);
    if(z.alpha>0.65)dot(point,pr*0.45,'#ffffff',z.alpha*0.8,{blend:'lighter'});
   }

   drawControlHandle(at(0.76,0,0.12),5.0,ink,{id:'cloud-ctrl',paramX:0,paramY:1,cursor:'move',label:s.controls[0].label+' / '+s.controls[1].label,valueText:fmtCtrlVal(0)+' · '+fmtCtrlVal(1),hint:'Drag to tweak width and balance'});

   if(f.correlation!=null&&!compact){
    const cc=corrColor(f.correlation);
    drawHudBadge(`CORR  ${f.correlation>=0?'+':''}${f.correlation.toFixed(2)}`,is3?14:x0+8,is3?44:y0+8,cc,cc);
   }
  }else if(f.type==='chain'){
   const N=f.nodes.length,wrap=compact&&N>6;
   const cell=(i)=>wrap?[-0.80+(i%5)*0.40,i<5?0.44:-0.38]:[-0.88+i*1.76/Math.max(1,N-1),0.04];
   const pos=f.nodes.map((n,i)=>{const [x,y]=cell(i);return at(x,y,Math.sin(i*0.9)*0.16);});

   laserPath(pos,ink,2.0,0.78);

   for(let pulse=0;pulse<3;pulse++){
    const u=((t*(0.38+imp*0.75)+pulse/3)%1)*(N-1);
    const i0=Math.min(N-2,Math.floor(u)),frac=u-i0;
    const pA=pos[i0],pB=pos[i0+1];
    glowNode([lerp(pA[0],pB[0],frac),lerp(pA[1],pB[1],frac)],3.4+imp*1.5,cyan,0.95);
   }

   f.nodes.forEach((n,i)=>{
    const [x,y]=cell(i),z0=Math.sin(i*0.9)*0.16;
    const p=pos[i], isFoc=focusIdx===i;
    const dim=focusIdx>=0&&!isFoc?0.34:1;
    const size=(compact?14:21)*(isFoc?1.22:1);

    if(is3){
     const fp=at(x,floorY,z0);
     path([p,fp],n.color,isFoc?1.5:0.9,0.34*dim,{dash:[3,4]});
     const pad=Array.from({length:21},(_,k0)=>{const a=k0/20*tau;return at(x+Math.cos(a)*0.08,floorY,z0+Math.sin(a)*0.08);});
     poly(pad,rgba(n.color,0.16*dim),rgba(n.color,0.55*dim),0.9,0.9);
     barBox(x,floorY,z0-0.14,0.095,0.20+n.level*0.62,0.12,n.color,0.78*dim,{peak:true});

     if(!compact&&(N<=6||isFoc)){
      const cw=isFoc?0.21:0.14,ch=isFoc?0.15:0.11,cyCard=y+(isFoc?0.52:0.44);
      const cardPts=[at(x-cw,cyCard-ch,z0),at(x+cw,cyCard-ch,z0),at(x+cw,cyCard+ch,z0),at(x-cw,cyCard+ch,z0)];
      poly(cardPts,rgba(n.color,isFoc?0.20:0.10),rgba(n.color,isFoc?0.90:0.52),isFoc?1.35:0.85,0.95*dim);
      const miniWave=Array.from({length:21},(_,k0)=>{
       const u=k0/20;
       let sy=Math.sin(u*tau*2+t*2.4+i)*n.level;
       if(n.sig==='center')sy=Math.sin(u*tau*2+t*2.6)*0.72*Math.sin(u*Math.PI);
       else if(n.sig==='comp')sy=clamp(Math.sin(u*tau*2.5+t*3)*1.45,-0.52,0.52);
       else if(n.sig==='reverb')sy=Math.exp(-u*4.2)*Math.sin(u*tau*6+t*2.2);
       else if(n.sig==='fft-wide')sy=Math.exp(-Math.pow((u-0.5)*3.4,2))*1.12-0.38;
       else if(n.sig==='geq')sy=[0.10,-0.28,-0.38,0.22,0.48,0.56,0.32,0.16][Math.min(7,Math.floor(u*8))];
       else if(n.sig==='mackie')sy=-0.22+0.92/(1+Math.exp(-(u-0.55)*9));
       else if(n.sig==='rumble')sy=u<0.26?-0.78+u*3.2:0.12+0.06*Math.sin(u*tau*2);
       else if(n.sig==='hiss')sy=u>0.66?0.20-(u-0.66)*2.4:0.20+0.08*Math.sin(u*tau*3+t);
       else if(n.sig==='norm')sy=Math.sin(u*tau*2+t*2.5)*0.70;
       else if(n.sig==='limit')sy=clamp(Math.sin(u*tau*2.5+t*3)*1.75,-0.54,0.54);
       return at(lerp(x-cw*0.84,x+cw*0.84,u),cyCard+sy*ch*0.68,z0);
      });
      if(n.sig==='center'||n.sig==='norm'||n.sig==='limit'){
       const ry=n.sig==='center'?0:n.sig==='norm'?ch*0.48:ch*0.38;
       path([at(x-cw*0.82,cyCard+ry,z0),at(x+cw*0.82,cyCard+ry,z0)],rgba(ink,0.55),0.9,0.9,{dash:[3,3]});
       if(ry>0)path([at(x-cw*0.82,cyCard-ry,z0),at(x+cw*0.82,cyCard-ry,z0)],rgba(ink,0.55),0.9,0.9,{dash:[3,3]});
      }
      path(miniWave,mixHex(n.color,'#ffffff',0.45),isFoc?1.9:1.3,0.95*dim);
     }
    }

    dot(p,size+8,n.color,0.12*dim,{blend:'lighter'});
    q.save();
    q.globalAlpha=dim;
    q.strokeStyle=rgba(n.color,0.28);q.lineWidth=2;
    q.beginPath();q.arc(p[0],p[1],size,0,tau);q.stroke();
    q.strokeStyle=rgba(n.color,0.34);q.lineWidth=5.5;
    q.beginPath();q.arc(p[0],p[1],size,-Math.PI/2,-Math.PI/2+tau*n.level);q.stroke();
    q.strokeStyle=isFoc?'#ffffff':n.color;q.lineWidth=isFoc?3.0:2.4;
    q.beginPath();q.arc(p[0],p[1],size,-Math.PI/2,-Math.PI/2+tau*n.level);q.stroke();
    q.restore();

    dot(p,size*0.64,'#0a1324',0.95*dim);
    glowNode(p,(3.5+n.level*5.5)*(isFoc?1.2:1),n.color,0.96*dim);
    addHit({id:'chain-node-'+i,kind:'focus',index:i,x:p[0],y:p[1],r:size+10,cursor:'pointer',color:n.color,prio:12,label:`${String(i+1).padStart(2,'0')} · ${n.full||n.name}`,valueText:n.spec?`${n.path} · ${n.spec}`:`Live level ${Math.round(n.level*100)}%`,hint:isFoc?'Tap to clear solo':`Live ${Math.round(n.level*100)}% · Tap to inspect stage`});

    const isStag=!wrap&&N>=8&&i%2===1;
    const lblOff=(wrap?27:34)+(isStag?22:0);
    if(isStag&&!compact)path([[p[0],p[1]+size+3],[p[0],p[1]+lblOff-10]],rgba(n.color,0.40*dim),0.8,1);
    label(n.name,p[0],p[1]+lblOff,isFoc?'#ffffff':muted,'center',Math.min(compact?8.5:9.4,(W-24)/N/3.4),isFoc?'700':'600');
    label(String(i+1).padStart(2,'0'),p[0],p[1]-(wrap?24:31),n.color,'center',9.5,'600');

    if(!is3&&isFoc&&!compact&&n.spec){
     const cw=176,ch=54,bx=clamp(p[0]-cw/2,x0+6,x1-cw-6),by=clamp(p[1]-size-ch-34,y0+34,y1-ch-10);
     q.save();
     q.fillStyle='rgba(7,13,26,0.92)';q.strokeStyle=rgba(n.color,0.88);q.lineWidth=1.1;
     q.beginPath();q.roundRect(bx,by,cw,ch,6);q.fill();q.stroke();
     q.restore();
     const midY=by+36;
     const mw=Array.from({length:24},(_,k0)=>{
      const u=k0/23;
      let sy=Math.sin(u*tau*2+t*3.2+i)*n.level;
      if(n.sig==='center')sy=Math.sin(u*tau*2+t*2.6)*0.72*Math.sin(u*Math.PI);
      else if(n.sig==='comp')sy=clamp(Math.sin(u*tau*2.5+t*3)*1.45,-0.52,0.52);
      else if(n.sig==='reverb')sy=Math.exp(-u*4.2)*Math.sin(u*tau*6+t*2.2);
      else if(n.sig==='fft-wide')sy=Math.exp(-Math.pow((u-0.5)*3.4,2))*1.12-0.38;
      else if(n.sig==='geq')sy=[0.10,-0.28,-0.38,0.22,0.48,0.56,0.32,0.16][Math.min(7,Math.floor(u*8))];
      else if(n.sig==='mackie')sy=-0.22+0.92/(1+Math.exp(-(u-0.55)*9));
      else if(n.sig==='rumble')sy=u<0.26?-0.78+u*3.2:0.12+0.06*Math.sin(u*tau*2);
      else if(n.sig==='hiss')sy=u>0.66?0.20-(u-0.66)*2.4:0.20+0.08*Math.sin(u*tau*3+t);
      else if(n.sig==='norm')sy=Math.sin(u*tau*2+t*2.5)*0.70;
      else if(n.sig==='limit')sy=clamp(Math.sin(u*tau*2.5+t*3)*1.75,-0.54,0.54);
      return [bx+7+u*(cw-14),midY-sy*10];
     });
     laserPath(mw,n.color,1.4,0.95);
     label(`${(n.full||n.name).toUpperCase()} · ${Math.round(n.level*100)}%`,bx+7,by+12,n.color,'left',7.5,'700');
     label(n.spec,bx+7,by+22,'#d8e6f8','left',7.2,'500');
    }
   });
   if(focusIdx>=0&&f.nodes[focusIdx]&&!compact){
    const fn=f.nodes[focusIdx];
    const detail=fn.spec?` · ${fn.spec.toUpperCase()}`:'';
    drawHudBadge(`STAGE ${String(focusIdx+1).padStart(2,'0')} · ${(fn.full||fn.name).toUpperCase()}${detail} · ${Math.round(fn.level*100)}%`,is3?14:x0+8,is3?44:y0+8,fn.color,'#f0f6ff');
   }
  }else if(f.type==='lanes'){
   const N=f.lanes.length;
   const laneBases=[],laneZs=[];
   f.lanes.forEach((lane,i)=>{
    const base=0.62-i*(1.24/Math.max(1,N-1)),z=0.52-i*0.34;
    laneBases.push(base);laneZs.push(z);
    const isFoc=focusIdx===i;
    const dim=focusIdx>=0&&!isFoc?0.22:1;
    const high=[],low=[],mid=[];
    for(let j=0;j<=96;j++){
     const u=j/96,x=u*2-1,amp=lane.fn(u)*(0.58/N+0.13);
     high.push(at(x,base+amp,z));
     low.push(at(x,base-amp,z));
     mid.push(at(x,base,z));
    }
    const lg=q.createLinearGradient(0,high[0][1]-28,0,low[0][1]+28);
    lg.addColorStop(0,rgba(lane.color,0.42*dim));
    lg.addColorStop(0.5,rgba(lane.color,0.16*dim));
    lg.addColorStop(1,rgba(lane.color,0.42*dim));
    poly([...high,...low.slice().reverse()],lg,null,0,0.92);
    laserPath(high,lane.color,isFoc?2.2:1.4,0.92*dim);
    path(low,lane.color,1.0,0.68*dim);
    path(mid,mixHex(lane.color,'#ffffff',0.5),0.75,0.45*dim);

    if(is3){
     const refPts=mid.map((_,j)=>at((j/96)*2-1,floorY,z));
     path(refPts,lane.color,0.9,0.22*dim);
    }

    const pt=at(-0.96,base+0.16,z);
    const midPt=at(0,base,z);
    const lx=clamp(pt[0],14,W-84);
    label((isFoc?'● ':'')+lane.label,lx,pt[1]-5,isFoc?'#ffffff':lane.color,'left',compact?9.5:11,isFoc?'700':'600');
    addHit({id:'lane-3d-'+i,kind:'focus',index:i,x:midPt[0],y:midPt[1],r:28,cursor:'pointer',color:lane.color,prio:10,label:`Stem · ${lane.label}`,valueText:isFoc?'Solo locked':'Full beat',hint:isFoc?'Tap to show all stems':'Tap to solo stem'});
    addHit({id:'lane-lbl-'+i,kind:'focus',index:i,x:lx+24,y:pt[1]-9,r:24,cursor:'pointer',color:lane.color,prio:11,label:`Stem · ${lane.label}`,valueText:isFoc?'Solo locked':'Full beat',hint:isFoc?'Tap to show all stems':'Tap to solo stem'});
   });

   const playX=((t*0.16)%1)*2-1;
   if(is3){
    const scanQuad=[at(playX,floorY,0.68),at(playX,floorY,-0.68),at(playX,0.82,-0.68),at(playX,0.82,0.68)];
    poly(scanQuad,rgba(cyan,0.08),rgba(cyan,0.38),0.9,0.9);
   }else{
    path([at(playX,-0.95),at(playX,0.95)],cyan,1.2,0.45);
   }

   for(let mi=0;mi<f.markers.length;mi++){
    const gxA=f.markers[mi]*2-1;
    const gxB=(f.takeMarkers?f.takeMarkers[mi]:f.markers[mi])*2-1;
    const pTop=at(gxA,laneBases[0]??0.62,laneZs[0]??0.52);
    const pBot=at(gxB,laneBases[N-1]??-0.62,laneZs[N-1]??0.18);
    laserPath([pTop,pBot],amberColor,1.4,0.88);
    glowNode(pTop,3.6,cyan,0.96);
    if(mi===0&&s.model==='align'){
     drawControlHandle(pBot,4.8,amberColor,{id:'align-ctrl',paramX:0,cursor:'ew-resize',label:s.controls[0].label,valueText:fmtCtrlVal(0),hint:'Drag sideways for pocket lock'});
    }else glowNode(pBot,3.6,amberColor,0.96);
   }
   if(focusIdx>=0&&f.lanes[focusIdx]&&!compact){
    const fl=f.lanes[focusIdx];
    drawHudBadge(`SOLO · ${fl.label.toUpperCase()}`,is3?14:x0+8,is3?44:y0+8,fl.color,'#f0f6ff');
   }
  }else if(f.type==='tiles'){
   const isSpec=s.model==='spectrogram';
   const plasmaColor=(v)=>v>0.75?mixHex(cyan,'#ffffff',(v-0.75)*2.6):v>0.42?mixHex(purple,cyan,(v-0.42)/0.33):mixHex('#1d356b',purple,v/0.42);

   if(is3&&isSpec){
    const cols=f.cols||24,rows=f.rows||Math.max(1,Math.floor(f.chunks.length/cols));
    const gridPts=[];
    for(let r=0;r<rows;r++){
     const row=[];
     for(let c0=0;c0<cols;c0++){
      const b=f.chunks[r*cols+c0];
      if(!b)continue;
      const x=b.x*2-1,z=b.y*1.56-0.78,yVal=floorY+0.08+b.z*1.08;
      row.push({pt:at(x,yVal,z),alpha:clamp(b.alpha)});
     }
     gridPts.push(row);
    }
    const rowOrder=Array.from({length:rows},(_,r)=>r);
    if(co<0)rowOrder.reverse();
    for(let idx=0;idx<rowOrder.length;idx++){
     const r=rowOrder[idx];
     const row=gridPts[r];
     if(!row||!row.length)continue;
     const nextR=co>=0?r+1:r-1;
     if(gridPts[nextR]&&gridPts[nextR].length===row.length){
      const rNext=gridPts[nextR];
      for(let c0=0;c0<row.length-1;c0++){
       const avgA=(row[c0].alpha+row[c0+1].alpha+rNext[c0].alpha+rNext[c0+1].alpha)*0.25;
       const col=plasmaColor(avgA);
       poly([row[c0].pt,row[c0+1].pt,rNext[c0+1].pt,rNext[c0].pt],rgba(col,0.22+avgA*0.58),rgba(col,0.42+avgA*0.38),0.55,1);
      }
     }
     const rowMax=Math.max(...row.map(c0=>c0.alpha));
     laserPath(row.map(cell=>cell.pt),plasmaColor(rowMax),1.25,0.48+rowMax*0.52);
     for(const cell of row){
      if(cell.alpha>0.80)glowNode(cell.pt,2.5,'#ffffff',0.86);
     }
    }
   }else if(is3){
    const cells=[...f.chunks].sort((a,b)=>at(a.x*2-1,0,a.z)[3]-at(b.x*2-1,0,b.z)[3]);
    const proj=cells.map(b=>{
     const x=b.x*2-1,cy0=b.y*1.36-0.64,z=b.z*1.15;
     return {b,x,z,cy0,pt:at(x,cy0,z)};
    });
    q.save();
    q.strokeStyle=rgba(ink,0.22);
    q.lineWidth=0.75;
    q.beginPath();
    for(let i=0;i<proj.length;i++){
     for(let j=i+1;j<Math.min(proj.length,i+6);j++){
      const dx=proj[i].x-proj[j].x,dy=proj[i].cy0-proj[j].cy0,dz=proj[i].z-proj[j].z;
      if(dx*dx+dy*dy+dz*dz<0.24){
       q.moveTo(proj[i].pt[0],proj[i].pt[1]);
       q.lineTo(proj[j].pt[0],proj[j].pt[1]);
      }
     }
    }
    q.stroke();
    q.restore();

    for(const item of proj){
     const {b,x,z,cy0,pt}=item;
     const pFloor=at(x,floorY,z);
     path([pt,pFloor],b.color,0.65,b.alpha*0.28);
     dot(pFloor,2.0*pFloor[2],b.color,b.alpha*0.28);
     barBox(x,cy0-0.05,z,b.w*1.6,0.10+b.alpha*0.18,b.h*1.1,b.color,clamp(0.42+b.alpha*0.58),{reflect:false});
     if(b.alpha>0.7)glowNode(pt,2.6,b.color,0.9);
    }
   }else{
    for(const b of f.chunks){
     const x=b.x*2-1,y=b.y*1.82-0.91;
     const col=isSpec?plasmaColor(clamp(b.alpha)):b.color;
     const pts=[at(x-b.w,y-b.h*0.48),at(x+b.w,y-b.h*0.48),at(x+b.w,y+b.h*0.48),at(x-b.w,y+b.h*0.48)];
     poly(pts,rgba(col,clamp(0.24+b.alpha*0.74)),rgba(mixHex(col,'#ffffff',0.35),b.alpha*0.55),0.75,1);
    }
   }
   drawControlHandle(at(-0.36,0.22,is3?0.25:0),4.6,cyan,{id:'tile-0',paramY:0,cursor:'ns-resize',label:s.controls[0].label,valueText:fmtCtrlVal(0),hint:'Drag up or down to tweak'});
   drawControlHandle(at(0.36,0.22,is3?0.25:0),4.6,magenta,{id:'tile-1',paramY:1,cursor:'ns-resize',label:s.controls[1].label,valueText:fmtCtrlVal(1),hint:'Drag up or down to tweak'});
  }else if(f.type==='dial'){
   const isPhase=s.model==='phase';
   const c=at(0,0,0.08);
   const aspect=is3?1:Math.max(1,(x1-x0)/(y1-y0));
   const baseR=is3?0.80:0.74;
   const ring=(r,z,steps=84)=>Array.from({length:steps+1},(_,i)=>{const a=tau*i/steps;return at(Math.sin(a)*r/aspect,Math.cos(a)*r,z);});
   const arc=(r,z,a0,a1,steps=40)=>Array.from({length:steps+1},(_,i)=>{const a=lerp(a0,a1,i/steps);return at(Math.sin(a)*r/aspect,Math.cos(a)*r,z);});

   const devAngle=f.amount*1.38;
   const inZone=isPhase?(f.amount>0.35):(Math.abs(f.amount)<0.10);
   const activeCol=isPhase?corrColor(f.amount):(inZone?mint:ink);
   const strobePhase=isPhase?t*0.35:(t*f.amount*3.4);

   if(is3){
    path(ring(0.88,-0.32),purple,12,0.18,{blend:'lighter'});
    path(ring(0.84,-0.16),purple,4.5,0.58);
    laserPath(ring(0.76,0.06),ink,2.2,0.88);

    if(isPhase){
     path(arc(0.94,0.14,-1.38,-0.15,24),coral,3.2,0.65);
     path(arc(0.94,0.14,-0.15,0.48,18),cyan,3.2,0.65);
     path(arc(0.94,0.14,0.48,1.38,24),mint,3.2,0.75);
    }else{
     for(let seg=0;seg<12;seg++){
      const a0=strobePhase+seg*(tau/12);
      path(arc(0.64,0.16,a0,a0+0.22,8),inZone?mint:cyan,2.2,inZone?0.86:0.50,{blend:'lighter'});
     }
    }

    const rotA=t*0.45,rotB=-t*0.32;
    laserPath(arc(0.92,0.18,rotA,rotA+1.0,28),cyan,1.5,0.52);
    path(arc(0.56,-0.08,rotB,rotB+1.8,28),purple,1.4,0.45,{dash:[4,5]});

    for(let i=0;i<60;i++){
     const a=i/60*tau,major=i%5===0;
     const r0=major?0.72:0.78,r1=major?0.89:0.85;
     path([at(Math.sin(a)*r0,Math.cos(a)*r0,0.26),at(Math.sin(a)*r1,Math.cos(a)*r1,0.26)],major?ink:muted,major?1.4:0.8,major?0.85:0.35);
    }

    const flRing=Array.from({length:49},(_,i)=>{const a=i/48*tau;return at(Math.sin(a)*0.75,floorY,Math.cos(a)*0.45);});
    poly(flRing,rgba(ink,0.08),rgba(ink,0.30),0.9,0.8);
   }else{
    path(ring(baseR*1.08,0),rgba(purple,0.35),1.2,0.75);
    path(ring(baseR*0.72,0),rgba(ink,0.24),1,0.6,{dash:[3,5]});
    if(isPhase){
     path(arc(baseR*1.06,0.04,-1.38,-0.15,24),coral,4.0,0.72);
     path(arc(baseR*1.06,0.04,-0.15,0.48,18),cyan,4.0,0.72);
     path(arc(baseR*1.06,0.04,0.48,1.38,24),mint,4.0,0.82);
    }else{
     for(let seg=0;seg<12;seg++){
      const a0=strobePhase+seg*(tau/12);
      path(arc(baseR*0.78,0.04,a0,a0+0.20,8),inZone?mint:cyan,2.4,inZone?0.84:0.46,{blend:'lighter'});
     }
    }
    for(let i=0;i<60;i++){
     const a=i/60*tau,major=i%5===0;
     const r0=baseR*(major?0.86:0.93),r1=baseR*1.04;
     path([at(Math.sin(a)*r0/aspect,Math.cos(a)*r0,0.05),at(Math.sin(a)*r1/aspect,Math.cos(a)*r1,0.05)],major?ink:muted,major?1.5:0.9,major?0.85:0.36);
    }
   }

   if(Math.abs(devAngle)>0.02){
    laserPath(arc(baseR*(is3?0.82:0.95),is3?0.24:0.10,0,devAngle,36),activeCol,is3?3.2:3.6,0.96);
   }
   if(!isPhase)glowNode(at(0,baseR*(is3?0.93:1.05),is3?0.28:0.1),3.2,mint,0.95);

   const pTip=at(Math.sin(devAngle)*(is3?0.74:baseR*0.88)/aspect,Math.cos(devAngle)*(is3?0.74:baseR*0.88),is3?0.34:0.12);
   laserPath([c,pTip],activeCol,2.5,0.98);
   drawControlHandle(pTip,5.4,activeCol,{id:'dial-tip',kind:'dial',paramX:isPhase?0:1,cursor:'move',label:isPhase?s.controls[0].label:s.controls[1].label,valueText:f.readout,hint:'Drag needle sideways'});
   dot(c,7,'#0b1426',1);
   glowNode(c,3.0,ink,0.9);

   if(!isPhase&&f.noteLabel)label(f.noteLabel,c[0],c[1]-(compact?34:42),ink,'center',compact?10.5:12.5,'600');
   label(f.readout,c[0],c[1]+(compact?36:44),activeCol,'center',compact?16:21,'700');
   label(f.subLabel||'',c[0],c[1]+(compact?52:62),muted,'center',9.5,'600');

   if(isPhase&&!compact){
    const phRad=((f.phaseDeg??0)/180)*Math.PI;
    const wx=is3?14:x0+8,wy=is3?44:y0+8,ww=126,wh=50;
    q.save();
    q.fillStyle='rgba(7,13,25,0.84)';q.strokeStyle=rgba(activeCol,0.48);q.lineWidth=1;
    q.beginPath();q.roundRect(wx,wy,ww,wh,5);q.fill();q.stroke();
    q.restore();
    const lPts=Array.from({length:36},(_,i)=>{const u=i/35;return [wx+6+u*(ww-12),wy+wh*0.64-Math.sin(u*tau*2+t*2.4)*(wh*0.23)];});
    const rPts=Array.from({length:36},(_,i)=>{const u=i/35;return [wx+6+u*(ww-12),wy+wh*0.64-Math.sin(u*tau*2+t*2.4+phRad)*(wh*0.23)];});
    path(lPts,cyan,1.4,0.85);
    path(rPts,activeCol,1.6,0.95);
    label(`L/R PHASE  ${Math.round(f.phaseDeg??0)}°`,wx+6,wy+11,rgba(muted,0.88),'left',7.5,'600');
   }
  }else if(f.type==='scores'){
   if(is3){
    const cOrig=[0.35,0.30,-0.25], hs=0.38;
    const cubeV=[];
    for(let ci=0;ci<8;ci++)cubeV.push(at(cOrig[0]+((ci&1)?hs:-hs),cOrig[1]+((ci&2)?hs:-hs),cOrig[2]+((ci&4)?hs:-hs)));
    for(let ci=0;ci<8;ci++){
     for(let b=0;b<3;b++){const cj=ci^(1<<b);if(cj>ci)path([cubeV[ci],cubeV[cj]],purple,0.8,0.28,{dash:[3,4]});}
    }
    const refC=at(cOrig[0],cOrig[1],cOrig[2]);
    glowNode(refC,4.2,'#ffffff',0.95);
    for(const [i,n] of f.rows.entries()){
     const ft=n.feats||[0.6,0.6,0.6];
     const isFoc=focusIdx===i, dim=focusIdx>=0&&!isFoc?0.26:1;
     const cp0=at(cOrig[0]+(ft[0]-0.5)*hs*1.8,cOrig[1]+(ft[1]-0.5)*hs*1.8,cOrig[2]+(ft[2]-0.5)*hs*1.8);
     laserPath([refC,cp0],n.color,isFoc?2.2:1.2,0.82*dim);
     glowNode(cp0,isFoc?5.0:3.2,n.color,dim);
    }
   }
   for(const [i,n] of f.rows.entries()){
    const isFoc=focusIdx===i, dim=focusIdx>=0&&!isFoc?0.26:1;
    const y=is3?floorY:0.64-i*0.44,z=0.68-i*0.38;
    const x=-0.88+n.score*0.86;
    const ft=n.feats||[0.6,0.6,0.6];
    let hitPt;
    if(is3){
     barBox(0,floorY,z,1.76,0.05,0.10,muted,0.20*dim,{reflect:false});
     barBox(x,floorY,z,n.score*1.76,isFoc?0.34:0.28,0.16,n.color,0.92*dim,{peak:true,reflect:true});
     hitPt=at(-0.88+n.score*1.76,floorY+0.28,z);
    }else{
     const trackStart=at(-0.86,y),trackEnd=at(0.76,y);
     path([trackStart,trackEnd],'rgba(56,82,116,0.45)',9,0.7*dim);
     const stop=at(-0.86+n.score*1.62,y);
     laserPath([trackStart,stop],n.color,isFoc?8:6.5,0.95*dim);
     glowNode(stop,4.5,n.color,dim);
     hitPt=stop;
    }
    const pos=at(-0.86,is3?-0.32:y+0.16,z);
    label((isFoc?'● ':'')+n.name+'  ·  '+Math.round(n.score*100)+'%',clamp(pos[0],14,W-145),pos[1],isFoc?'#ffffff':n.color,'left',compact?10:11,isFoc?'700':'600');
    addHit({id:'score-3d-'+i,kind:'focus',index:i,x:hitPt[0],y:hitPt[1],r:26,cursor:'pointer',color:n.color,prio:12,label:`${n.name} · ${Math.round(n.score*100)}%`,valueText:`Timing ${Math.round(ft[0]*100)}% · Tone ${Math.round(ft[1]*100)}%`,hint:isFoc?'Tap to show all flips':'Tap to check vibe match'});
   }
   if(focusIdx>=0&&f.rows[focusIdx]&&!compact){
    const fn=f.rows[focusIdx], ft=fn.feats||[0.5,0.5,0.5];
    drawHudBadge(`${fn.name.toUpperCase()} · TM ${Math.round(ft[0]*100)}% · TN ${Math.round(ft[1]*100)}% · TX ${Math.round(ft[2]*100)}%`,is3?14:x0+8,is3?44:y0+8,fn.color,'#f0f6ff');
   }
  }

  drawScanner3D();

  const activeProbe=state.probe??(!is3?state.hoverX:null);
  if(activeProbe!=null&&!hoverId){
   const px=(activeProbe*2-1);
   const topPt=at(px,is3?0.90:1,0.8),botPt=at(px,is3?floorY:-1,0.8);
   path([botPt,topPt],ink,1.15,state.probe!=null?0.88:0.52,{dash:[4,4]});
   glowNode(topPt,3.2,ink,0.95);

   if(!is3&&probeReadouts.length){
    for(const pr of probeReadouts){
     if(pr.dash)dot(pr.pt,3.4,pr.color,0.85);
     else glowNode(pr.pt,4.2,pr.color,1);
    }
    const primary=probeReadouts.find(p0=>!p0.dash)||probeReadouts[0];
    const refSample=probeReadouts.find(p0=>p0.dash);
    const lines=[
     `${state.probe!=null?'LOCK':'PROBE'}  ${formatXTick(activeProbe)}`,
     `${primary.label.toUpperCase()}  ${formatProbeVal(primary.val)}`
    ];
    if(refSample){
     const delta=primary.val-refSample.val;
     const dStr=f.yUnit==='eq-db'?(delta>=0?'+':'')+(delta*(s.model==='master-eq'?12:36)).toFixed(1)+' dB':(delta>=0?'+':'')+delta.toFixed(2);
     lines.push(`DELTA  ${dStr}`);
    }
    const boxW=138,boxH=14+lines.length*15;
    const bx=clamp(topPt[0]+12,x0+6,x1-boxW-6);
    const by=clamp(primary.pt[1]-boxH/2,y0+8,y1-boxH-8);
    q.save();
    q.fillStyle='rgba(8,14,26,0.92)';
    q.strokeStyle=rgba(ink,0.68);
    q.lineWidth=1;
    q.beginPath();
    q.roundRect(bx,by,boxW,boxH,6);
    q.fill();q.stroke();
    q.restore();
    lines.forEach((ln,idx)=>label(ln,bx+9,by+18+idx*15,idx===0?ink:idx===1?'#eef5ff':muted,'left',9.5,idx===0?'700':'500'));
   }else{
    label((state.probe!=null?'LOCK ':'PROBE ')+Math.round(activeProbe*100)+'%',x0,H-40,ink,'left',10,'600');
   }
  }

  drawHoverOverlay();
  drawKnobSyncOverlay();

  canvas.dataset.drawn=s.model+':'+state.mode;
  canvas.dataset.key=String(round(state.yaw))+','+String(round(state.pitch))+':'+(state.compare?1:0)+':'+(state.explode?1:0)+':'+(state.scanner?1:0);
 }
 return {resize,draw,hitTest};
}
const whiteBar='#728ea9',amberColor='#ffc887';

export {createRenderer};

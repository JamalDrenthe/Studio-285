// Adapted from JamalDrenthe/Studio-285-Visuals @ 160a5c3.
import {groups} from './catalog.js';
const clamp=(v,l=0,h=1)=>Math.min(h,Math.max(l,v)), lerp=(a,b,t)=>a+(b-a)*t, tau=2*Math.PI;
const gauss=(x,m,w)=>Math.exp(-(((x-m)/Math.max(.001,w))**2));
const rnd=i=>{const h=Math.sin(i*12.9898+78.233)*43758.5453;return h-Math.floor(h);};
const soft=(x,k)=>Math.tanh(x*k)/Math.tanh(k);
const normFreq=x=>clamp(Math.log(Math.max(20,x)/20)/Math.log(1000));
const blue='#416eb5', sigmoid=z=>1/(1+Math.exp(-z));
const DSP_NOTES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

function dspMeta(model){
 switch(model){
  case 'eq': case 'master-eq': case 'ai-eq':
   return {dspKind:'eq',yUnit:'eq-db',wAxis:'PHASE & MOTION',axes4D:['FREQ','GAIN','TIME','PHASE']};
  case 'eq-dyn':
   return {dspKind:'eq-dyn',yUnit:'eq-db',wAxis:'SIDECHAIN LEVEL',axes4D:['FREQ','DYN GAIN','TIME','SIDECHAIN']};
  case 'compress': case 'master-comp':
   return {dspKind:'comp',yUnit:'comp-db',wAxis:'RATIO & KNEE',axes4D:['IN dB','OUT dB','TIME','RATIO/GR']};
  case 'tanh': case 'clip': case 'distort':
   return {dspKind:'shaper',yUnit:'bipolar',wAxis:'DRIVE & GRIT',axes4D:['IN','OUT','WAVE','DRIVE']};
  case 'filter': case 'flanger': case 'phaser': case 'formant': case 'resonator': case 'reference': case 'master-ai':
   return {dspKind:'spec-curve',yUnit:'spec-db',wAxis:'PHASE & SWEEP',axes4D:['FREQ','CURVE','TIME','PHASE']};
  case 'linear':
   return {dspKind:'linear-fir',yUnit:'bipolar',wAxis:'TAPS & RING',axes4D:['PRE/POST','HIT','WINDOW','TAPS']};
  case 'shimmer': case 'dereverb':
   return {dspKind:'reverb',yUnit:'spec-db',wAxis:'TAIL & GLOW',axes4D:['TIME','ENERGY','LAYERS','PITCH/RT']};
  case 'spectrum':
   return {dspKind:'spectrum',yUnit:'spec-db',wAxis:'TIME TRAILS',axes4D:['FREQ','LEVEL','TRAIL','CREST']};
  case 'loudness':
   return {dspKind:'loudness',yUnit:'lufs',wAxis:'LUFS TARGET',axes4D:['TIME','LUFS','WINDOW','TARGET']};
  case 'bands': case 'vocoder': case 'v-exciter': case 'm-exciter': case 'shift': case 'dither': case 'ai-mix':
   return {dspKind:'bars',yUnit:'pct',wAxis:'BAND MOTION',axes4D:['BAND','ENERGY','RAW/WET','TIME']};
  case 'stereo': case 'vector': case 'multi-stereo':
   return {dspKind:'cloud',yUnit:'bipolar',wAxis:'PHASE LOCK',axes4D:['SIDE','MID','DEPTH','PHASE']};
  case 'chain': case 'mix-assistant': case 'legacy':
   return {dspKind:'chain',yUnit:'pct',wAxis:'CHAIN FLOW',axes4D:['STAGE','LEVEL','DEPTH','TIME']};
  case 'align': case 'stems':
   return {dspKind:'lanes',yUnit:'bipolar',wAxis:'POCKET LOCK',axes4D:['TIME','LEVEL','STEMS','MOTION']};
  case 'spectrogram':
   return {dspKind:'spectrogram',yUnit:'pct',wAxis:'TIME HEATMAP',axes4D:['TIME','ENERGY','FREQ','MOTION']};
  case 'grains':
   return {dspKind:'grains',yUnit:'pct',wAxis:'GRAIN PHASE',axes4D:['TIME','PITCH','STEREO','WINDOW']};
  case 'tuner':
   return {dspKind:'tuner',yUnit:'bipolar',wAxis:'PITCH LOCK',axes4D:['CENTS','TUNE','STROBE','TIME']};
  case 'phase':
   return {dspKind:'phase',yUnit:'bipolar',wAxis:'PHASE LOCK',axes4D:['L/R PHASE','CORR','ANGLE','TIME']};
  case 'cymatics':
   return {dspKind:'cymatics',yUnit:'pct',wAxis:'4D PHASE W',axes4D:['MODE N','MODE M','DEPTH Z','PHASE W']};
  case 'matches':
   return {dspKind:'scores',yUnit:'pct',wAxis:'VIBE MATCH',axes4D:['TIMING','TONE','TEXTURE','MATCH']};
  default:
   return {dspKind:'time-wave',yUnit:'bipolar',wAxis:'HYPER TIME',axes4D:['TIME','LEVEL','RAW/WET','SLICES']};
 }
}

function frame(s,params,t,profile,compare,impulse=0){
 const fullParams=s.controls.map((r,i)=>params[i]??r.value);
 const n=s.controls.map((r,i)=>clamp((fullParams[i]-r.min)/Math.max(1e-6,r.max-r.min)));
 const [a,b,c,d=.5,e=.5,f0=.5]=n;
 const [A,B,C,D=0,E=0,F=0]=fullParams;
 const k=s.model;
 const imp=clamp(impulse||0,0,1.5);
 const col=groups[s.group][1], cyan='#68dff4', purple='#947aff', mint='#83edd0', amber='#ffca83', pink='#f496e5', coral='#ff7e8f', dim='#6883a6';
 const sig=profile==='Vocal'?1:profile==='Drums'?2:3;
 const rate=profile==='Vocal'?1.1:profile==='Drums'?1.55:.85;
 const meta=dspMeta(k);

 const ref=x=>{
  const breath=profile==='Drums'?.07*Math.abs(Math.sin(t*3.2))*gauss(x,.18,.16)+.06*Math.abs(Math.cos(t*4.6))*gauss(x,.72,.14)
   :profile==='Vocal'?.05*Math.sin(t*1.9+x*5)*gauss(x,.44,.22)
   :.045*Math.sin(t*1.4+x*8);
  const surge=imp*.24*(.65+.35*Math.cos(x*14-t*4));
  return clamp(.48+.12*Math.sin(x*11+rate)+.07*Math.sin(x*23-1.4)+.14*gauss(x,.39,.21)-.18*x+breath+surge,0.03,0.97);
 };
 const env=x=>{
  if(profile==='Drums')return .08+.84*(.95*Math.exp(-Math.max(0,x-.08)*12)*(x>=.08?1:0)+.78*Math.exp(-Math.max(0,x-.38)*13)*(x>=.38?1:0)+.88*Math.exp(-Math.max(0,x-.68)*11)*(x>=.68?1:0));
  return .10+.74*(.82*gauss(x,.13,.085)+.92*gauss(x,.42,.09)+.96*gauss(x,.70,.085)+.55*gauss(x,.93,.055));
 };
 const w=(x,p=0)=>{
  const u=(28+sig*7)*x+p;
  return clamp((Math.sin(u)+.31*Math.sin(u*2.01+.7)+.14*Math.sin(u*3.07))*env(x)*.68*(1+imp*.40),-0.96,0.96);
 };
 const h=(x,c0=.2)=>.25+.51*gauss(x,c0,.16)+.10*Math.sin(x*18)+.05*Math.cos(x*63);
 const lobes=(x,shift=0,bw=1)=>clamp(.08+.60*gauss(x,.26+shift,.078*bw)+.44*gauss(x,.51+shift,.095*bw)+.27*gauss(x,.75+shift,.075*bw));
 const notch=(x,f,d0=.18,width=.06)=>d0*gauss(x,f,width);
 const phaseT=t*.65;
 const wave=x=>w(x,phaseT);
 const layer=(fn,label,color,z=.0,opt={})=>({fn,label,color,z,steps:104,...opt});
 const p=(a1,a2)=>[layer(a1,'Raw',dim,-.52,{dash:true}),layer(a2,'Wet',col,.32)];
 const paths=(arr,detail={})=>({type:'paths',arr,...meta,...detail});
 const tracks=(curves,detail={})=>paths(curves.map(([fn0,l,x,z])=>layer(fn0,l,x,z)),detail);
 const id=x=>x;

 // 0. CYMATIC RESONANCE ENGINE (2D Plate / 3D Chamber / 4D Hypersphere & Tunnel)
 if(k==='cymatics'){
  const sharpness=a;
  const harmMix=b;
  const manualW=C;
  const driveAmt=d;
  const rootBase=clamp(E||220,55,880);
  const chamberZoom=clamp((F||100)/100,0.6,1.5);
  const pitchDrift=profile==='Drums'?(1+.06*Math.sin(t*3.1)):profile==='Vocal'?(1+.04*Math.sin(t*1.45)):(1+.03*Math.cos(t*1.1));
  const fRoot=rootBase*pitchDrift;
  const ratios=profile==='Drums'?[1,1.5,2.24,3.12]:profile==='Vocal'?[1,1.4983,2.0,2.5198]:[1,1.2599,1.4983,2.0];
  const baseAmp=compare?0.24:clamp(0.28+driveAmt*0.58+imp*0.35,0.14,1.0);
  const peaks=ratios.map((rt,idx)=>{
   const hz=fRoot*rt;
   const mEx=69+12*Math.log2(hz/440), mRd=Math.round(mEx);
   const oct=Math.floor(mRd/12)-1;
   const pOct=Math.max(0,Math.log2(hz/45));
   const pulse=.82+.18*Math.sin(t*(1.8+idx*.75)+idx*1.1);
   const amp=clamp(baseAmp*(idx===0?1:(.22+harmMix*.72)*(1-idx*.18))*pulse,0.03,1.0);
   return {
    frequencyHz:hz,
    amplitude:amp,
    midiNote:mRd,
    noteName:DSP_NOTES[((mRd%12)+12)%12]+oct,
    centsOffset:Math.round((mEx-mRd)*100),
    modeN:clamp(1.6+pOct*1.38+sharpness*.45,1,12),
    modeM:clamp(1.1+pOct*1.02+harmMix*.35,1,9),
    modeP:clamp(1.1+((pOct*1.25+idx*1.15)%5.8),1,8)
   };
  });
  const subBass=clamp((profile==='Drums'?.64:.34)*baseAmp*(.72+.28*Math.sin(t*2.6))+imp*.38,0.05,1);
  const lowMid=clamp((profile==='Vocal'?.66:.48)*baseAmp*(.75+.25*Math.cos(t*1.9+1))+imp*.24,0.05,1);
  const highMid=clamp((.36+harmMix*.46)*baseAmp*(.74+.26*Math.sin(t*2.3+2.2)),0.04,1);
  const air=clamp((.18+harmMix*.42+sharpness*.18)*baseAmp*(.7+.3*Math.cos(t*3.1)),0.03,1);
  const rms=clamp(baseAmp*(.78+.22*Math.sin(t*2.1))+imp*.26,0.05,0.99);
  const dbFS=Math.max(-96,20*Math.log10(Math.max(1e-4,rms*0.62)));
  const spectralCentroid=clamp(Math.log2(Math.max(60,fRoot)/60)/5.2+harmMix*.18,0.05,0.98);
  const stereoCoherence=clamp(0.88-harmMix*0.36+0.12*Math.sin(t*1.2),-1,1);
  const wCoordinate=clamp(manualW+0.18*Math.sin(t*0.65)*(0.4+rms*0.6),-1,1);
  return {
   type:'cymatics',...meta,
   rms,dbFS,subBass,lowMid,highMid,air,spectralCentroid,stereoCoherence,wCoordinate,
   peaks,nodalSharpness:sharpness,harmonicMix:harmMix,manualWOffset:manualW,
   drive:driveAmt,modePitchHz:fRoot,chamberZoom,
   labels:['Nodal Field','Harmonics','4D Phase W']
  };
 }

 // 1. EQ FAMILY (Parametric EQ, Master EQ, Dynamic EQ, AI EQ)
 if(k==='eq'||k==='master-eq'||k==='eq-dyn'||k==='ai-eq'){
  let fn,dynDepth=0,bandPositions=[.20,.49,.78];
  if(k==='eq'){
   const midX=normFreq(D||1200);
   const midW=clamp(0.22/Math.sqrt(Math.max(0.4,E||1.6)),0.035,0.28);
   const outOff=(F||0)/36;
   bandPositions=[.20,midX,.78];
   fn=x=>clamp(.5+A/36*(1-sigmoid((x-.24)*13))+B/30*gauss(x,midX,midW)+C/36*sigmoid((x-.70)*13)+outOff,0.02,0.98);
  }else if(k==='master-eq'){
   const loX=normFreq(D||110), hiX=normFreq(E||8500);
   const tilt=(F||0)/18;
   bandPositions=[loX,.50,hiX];
   fn=x=>clamp(.5+A/18*(1-sigmoid((x-loX)*11))+B/15*gauss(x,.50,.19)+C/18*sigmoid((x-hiX)*10)+tilt*(x-.5),0.02,0.98);
  }else if(k==='eq-dyn'){
   const freqX=normFreq(A);
   const qW=clamp(0.15/Math.sqrt(Math.max(0.5,D||2.8)),0.025,0.16);
   const atkSpeed=1.4+(1-e)*3.2;
   const scDrive=0.55+f0*0.85;
   const scLevel=clamp((.28+.54*(.5+.5*Math.sin(t*atkSpeed+sig)*Math.cos(t*1.15+.4))+.18*Math.sin(t*5.1)**2)*scDrive+imp*.52,0,1);
   const over=Math.max(0,scLevel-b);
   dynDepth=compare?0:clamp(over*1.45,0,1)*c*.44;
   bandPositions=[freqX];
   fn=x=>clamp(.50-dynDepth*gauss(x,freqX,qW),0.04,0.96);
  }else{
   const loAnchor=(D||0)/24, pres=(E||0)/24, outTrim=(F||0)/24;
   fn=x=>clamp(ref(x)+a*(b-.48)*.26*Math.sin(x*6)+a*(.10-.18*c)*Math.cos(x*12)+loAnchor*gauss(x,.18,.14)+pres*gauss(x,.64,.16)+outTrim,0.04,0.96);
  }
  const activeFn=compare?(k==='ai-eq'?ref:x=>.5):fn;
  const phaseFn=x=>{
   const dx=0.015;
   const df=(activeFn(clamp(x+dx))-activeFn(clamp(x-dx)))/(2*dx);
   return clamp(df*0.26,-0.9,0.9);
  };
  const extra=k==='eq-dyn'?{
   dynDepth,
   dynReadout:`-${(dynDepth*36).toFixed(1)} dB DYN`,
   bands:bandPositions,
   points:true,
   phaseFn,
   fftSculpt:activeFn
  }:{
   bands:bandPositions,
   points:true,
   phaseFn,
   fftSculpt:k==='ai-eq'?x=>.5+(activeFn(x)-ref(x)):activeFn
  };
  return paths(p(k==='ai-eq'?ref:x=>.5,activeFn),{min:0,max:1,mid:.5,...extra});
 }

 // 2. DYNAMICS TRANSFER CURVES (Compressor, Master Compressor)
 if(k==='compress'||k==='master-comp'){
  const minDb=k==='compress'?-60:-36;
  const threshold=a, ratio=compare?1:B;
  const makeup=k==='master-comp'?(compare?0:c*.22):(compare?0:f0*.26);
  const atkFactor=k==='compress'?d:d;
  const relFactor=k==='compress'?e:e;
  const scHpf=k==='master-comp'?f0:0;
  const fn=x=>{
   const knee=k==='compress'?c*.28:.18;
   const d0=x-threshold;
   const after=d0>knee/2?threshold+d0/ratio:(d0<-knee/2||knee<1e-5?x:x+(1/ratio-1)*(d0+knee/2)**2/(2*knee));
   return clamp(after+makeup,0,1);
  };
  const pulse=profile==='Drums'
   ?.24+.68*Math.pow(Math.max(0,Math.sin(t*2.8)),3)+.14*Math.abs(Math.sin(t*1.2))
   :profile==='Vocal'
   ?.34+.42*(.5+.5*Math.sin(t*1.65))+.18*(.5+.5*Math.sin(t*3.7+.9))
   :.40+.38*(.5+.5*Math.sin(t*1.35))+.16*(.5+.5*Math.cos(t*2.9));
  const scFilterScale=1-scHpf*(profile==='Drums'?0.22:0.10);
  const atkTransient=(1-atkFactor*0.24);
  const liveIn=clamp((pulse*scFilterScale)+imp*.45,0.06,0.98);
  const rawOut=fn(liveIn);
  const liveOut=clamp(lerp(rawOut,clamp(liveIn+makeup,0,1),atkFactor*0.20),0,1);
  const grNorm=compare?0:Math.max(0,(liveIn+makeup)-liveOut)*atkTransient;
  const grDb=grNorm*Math.abs(minDb);
  const grHistory=u=>{
   const tt=Math.max(0,t-(1-u)*(1.6+relFactor*1.8));
   const impTail=imp*Math.exp(-(1-u)*(4.5-relFactor*2.4))*.45;
   const lv=clamp(((profile==='Drums'?.24+.68*Math.pow(Math.max(0,Math.sin(tt*2.8)),3):.36+.42*(.5+.5*Math.sin(tt*1.65))+.16*(.5+.5*Math.sin(tt*3.7+.9)))*scFilterScale)+impTail,0.06,0.98);
   const rawGr=Math.max(0,(lv+makeup)-fn(lv));
   return compare?0:rawGr*(0.82+relFactor*0.32)*(1-atkFactor*0.18);
  };
  return paths(p(id,fn),{
   min:0,max:1,minDb,bands:[threshold],points:true,
   threshold,ratio,liveIn,liveOut,grDb,grHistory
  });
 }

 // 3. WAVESHAPERS (Saturator, Clipper, Distortion)
 if(k==='tanh'||k==='clip'||k==='distort'){
  const drive=1+a*(k==='distort'?10:k==='clip'?6:5.5);
  const ceiling=k==='clip'?Math.pow(10,B/20):1;
  const outScale=Math.pow(10,(F||0)/24);
  const shape=(xx)=>{
   if(compare)return xx;
   if(k==='clip'){
    const hard=clamp(xx*drive,-ceiling,ceiling);
    const softC=soft(xx*drive/Math.max(0.08,ceiling),0.85+d*1.1)*ceiling;
    const osSmooth=1-(1-e)*0.06*Math.sin(xx*12);
    return clamp(lerp(hard,softC,c)*osSmooth*outScale,-1,1);
   }
   if(k==='distort'){
    const asym=(b-.5)*.55;
    const gritGain=1+e*.85;
    const toneMix=0.72+d*0.42;
    const raw=2/(1+Math.exp(-(xx+asym)*drive*2.8*gritGain))-1;
    const dc=2/(1+Math.exp(-asym*drive*2.8*gritGain))-1;
    return clamp(lerp(xx,clamp((raw-dc*.35)*toneMix,-1,1),c)*outScale,-1,1);
   }
   const bias=(b-.5)*.48;
   const warmth=0.75+e*0.75;
   const toneTilt=0.82+d*0.36;
   return clamp(lerp(xx,(soft((xx+bias)*drive*warmth,1.05)-soft(bias*drive*warmth,1.05)*.28)*toneTilt,c)*outScale,-1,1);
  };
  const fn=x=>clamp((shape(2*x-1)+1)/2,0.01,0.99);
  const liveSine=clamp(Math.sin(t*2.6)*.86+imp*.38,-0.98,0.98);
  const liveIn=(liveSine+1)/2;
  const liveOut=fn(liveIn);
  const drvNorm=compare?0:clamp((drive-1)/9+imp*.25,0,1)*(k==='clip'?1:c);
  const asymAmt=k==='clip'?d*0.18:Math.abs(b-.5)*2+(k==='tanh'?e*.35:e*.25);
  const hiScale=k==='clip'?(1-e*.35):(0.55+d*0.75);
  const harmonics=[
   clamp((0.88+imp*.10)*clamp(outScale,0.5,1.2),0,1),
   clamp(asymAmt*drvNorm*.65,0.02,0.92),
   clamp(drvNorm*(k==='clip'?.68:.52)*(0.75+e*0.45),0.02,0.92),
   clamp(asymAmt*drvNorm*.42*hiScale,0.01,0.78),
   clamp(drvNorm*(k==='clip'?.50:k==='distort'?.46:.28)*hiScale,0.01,0.80),
   clamp(asymAmt*drvNorm*.24*hiScale,0.01,0.60),
   clamp(drvNorm*(k==='clip'?.36:k==='distort'?.32:.14)*hiScale,0.01,0.66)
  ];
  const waveIn=u=>clamp(Math.sin(u*tau*2+t*2.4)*(.82+imp*.24),-1,1);
  const waveOut=u=>shape(waveIn(u));
  return paths(p(id,fn),{
   min:0,max:1,mid:.5,bands:[.5],
   ceiling:k==='clip'?ceiling:null,
   liveIn,liveOut,harmonics,waveIn,waveOut
  });
 }

 // 4. SPECTRAL BARS (Multiband, Vocoder, Exciters, Frequency Shifter, Dither, AI Mix)
 if(k==='bands'||k==='vocoder'||k==='v-exciter'||k==='m-exciter'||k==='shift'||k==='dither'||k==='ai-mix'){
  const arr=[];
  const count=k==='vocoder'?Math.round(A):k==='shift'?32:36;
  const motion=j=>.82+.18*Math.sin(t*(1.8+rate)+j*.43)+imp*.32;
  const xLo=k==='bands'?clamp(normFreq(D||180),0.12,0.48):.333;
  const xHi=k==='bands'?clamp(normFreq(E||3200),xLo+0.14,0.88):.667;
  for(let j=0;j<count;j++){
   const x=(j+.5)/count,g=x<xLo?0:x<xHi?1:2;
   const liveBase=ref(x)*(.64+.36*rnd(j+2))*motion(j);
   let dry=clamp(liveBase,0.04,0.94);
   let wet=dry;
   if(k==='bands'){
    const makeup=(F||0)/28;
    const gr=n[g]*.62*(.65+.35*Math.sin(t*2.3+g*1.9)**2);
    wet=clamp(dry*(1-gr)+makeup,0.03,0.98);
   }else if(k==='vocoder'){
    const fShift=.11*Math.sin(t*1.15)+(d-.5)*.28;
    const carrier=.22+.78*(.55+.45*Math.cos(j*1.7-t*2.1))*(.45+.55*b);
    const modEnv=lobes(x,fShift,1.05);
    const unvoiced=e*0.32*Math.pow(x,2.1)*(.5+.5*rnd(j+17));
    dry=clamp(.14+.62*modEnv*(.7+.3*rnd(j+4)),0.05,0.92);
    wet=clamp(.06+(modEnv*carrier*(.82+.28*c)+unvoiced)*(.35+.75*f0),0.04,0.96);
   }else if(k==='v-exciter'){
    const cutX=normFreq(A);
    const silk=0.55+d*0.75;
    const harmDens=0.6+e*0.8;
    const ceilScale=clamp(Math.pow(10,(F??-1)/24),0.55,1.0);
    const harm=x>cutX?(.14+.42*b)*c*silk*Math.exp(-Math.max(0,x-cutX)*(2.6-harmDens*.9))*(.6+.4*Math.sin(t*2.5+j*1.3)**2):0;
    wet=clamp((dry+harm)*ceilScale,0.04,0.98);
   }else if(k==='m-exciter'){
    const focus=clamp(normFreq(D||4200)*0.6+b*0.4,0.18,0.88);
    const parity=0.72+((j%2===0)?e*.45:(1-e)*.45);
    const outTrim=(F||0)/22;
    const harm=a*c*.54*parity*gauss(x,focus,.20)*(.55+.45*Math.cos(t*2.2+j*1.1)**2);
    wet=clamp(dry+harm+outTrim,0.04,0.98);
   }else if(k==='shift'){
    const fineShift=(d-.5)*.08;
    const shiftOffset=(a-.5)*.46+fineShift;
    const spread=0.024+e*0.030;
    const damp=Math.pow(1-f0*0.48,x*2.2);
    const peaks=[.22,.36,.50,.64,.78];
    const specAt=(u)=>peaks.reduce((acc,pk,idx)=>acc+(.62/(1+idx*.22))*gauss(u,pk,spread),0);
    dry=clamp(.08+specAt(x)*motion(j),0.04,0.95);
    const shifted=(specAt(x-shiftOffset)+b*.32*specAt(x-shiftOffset*1.6))*damp;
    wet=clamp(.08+lerp(specAt(x),shifted,c)*motion(j),0.04,0.97);
   }else if(k==='dither'){
    const floorScale=.10+.58*(1-a);
    const dcShift=(d-.5)*.14;
    const blankGate=1-e*(x<.25?.42:.12);
    const hiBoost=0.65+f0*0.95;
    const stoch=.55+.45*rnd(j+Math.floor(t*14)*37);
    dry=clamp(floorScale*(.55+.35*rnd(j+9)),0.04,0.88);
    const flatNoise=floorScale*stoch;
    const shapedNoise=floorScale*(.10+1.15*hiBoost*Math.pow(x,2.6))*stoch;
    wet=clamp((lerp(flatNoise,shapedNoise,b)*(.35+.65*c)*blankGate)+dcShift,0.03,0.96);
   }else if(k==='ai-mix'){
    const subLift=(d-.5)*.22*gauss(x,.14,.16);
    const voxLift=(e-.5)*.22*gauss(x,.50,.18);
    const headScale=0.72+f0*0.36;
    wet=clamp((dry+(.24*(n[g]-.42))+.08*gauss(x,.50,.34)+subLift+voxLift)*headScale,0.04,0.96);
   }
   arr.push({x,dry,wet:compare?dry:clamp(wet,0.03,0.98),color:[amber,col,cyan][g]});
  }
  const crossovers=k==='bands'?[xLo,xHi]:k==='v-exciter'?[normFreq(A)]:[];
  return {
   type:'bars',arr,...meta,crossovers,
   labels:k==='dither'?['Quant noise','Shaped dither']:k.includes('exciter')?['Raw','Sparkle']:k==='vocoder'?['Vox body','Vocoder carrier']:['Raw','Wet']
  };
 }

 // 5. TIME-DOMAIN DYNAMICS & AUDIO REPAIR
 if(k==='gate'||k==='transient'||k==='rider'||k==='breath'||k==='declick'||k==='deplosive'||k==='maximizer'||k==='restore'||k==='declip'||k==='isolate'||k==='smart-dynamics'){
  const markers=k==='breath'?[.28,.56,.84]:k==='declick'?[.29,.53,.74]:k==='deplosive'?[.18,.58]:k==='restore'?[.27,.64]:k==='declip'?[.14,.42,.70]:[];
  const q=x=>markers.reduce((y,m)=>Math.max(y,gauss(x,m,k==='declick'?.009+b*.011:k==='deplosive'?.032+a*.036:.042)),0);
  const percWave=x=>{
   const hit=(x0)=>x<x0?0:Math.sin((x-x0)*(80+(e*65))+phaseT)*Math.min(1,(x-x0)*42)*Math.exp(-(x-x0)*8.5);
   return (hit(.10)+.82*hit(.55))*.88;
  };
  let dry=k==='transient'?percWave:wave, wet, extraLayers=[], symRail=null;
  switch(k){
   case 'gate':{
    const thr=.08+a*.56;
    const hyst=f0*.10;
    const rangeFloor=1-e;
    const atkSlope=10-d*6;
    symRail=thr;
    const gateEnv=x=>{
     const ev=env(x)*.78;
     const open=clamp((ev-(thr-hyst)+b*.10)*(atkSlope-2.5*c),0,1);
     return lerp(rangeFloor,1,open);
    };
    wet=x=>wave(x)*gateEnv(x);
    extraLayers=[layer(x=>thr,'+Thresh',amber,.72,{dash:true}),layer(x=>-thr,'−Thresh',amber,.72,{dash:true})];
    break;
   }
   case 'transient':{
    const atkBoost=(a-.5)*1.55;
    const susBoost=(b-.5)*1.15;
    const winLen=0.020+d*0.048;
    const outTrim=Math.pow(10,(F||0)/24);
    const shapeEnv=x=>{
     const atkWin=gauss(x,.13,winLen)+gauss(x,.58,winLen);
     const susWin=gauss(x,.29,.12)+gauss(x,.74,.12);
     return clamp(1+atkBoost*atkWin+susBoost*susWin,0.12,1.65);
    };
    wet=x=>clamp(lerp(dry(x),clamp(dry(x)*shapeEnv(x),-0.98,0.98),c)*outTrim,-0.98,0.98);
    break;
   }
   case 'rider':{
    const target=.18+a*.44;
    const floorLvl=0.08+e*0.18;
    const outTrim=Math.pow(10,(F||0)/24);
    symRail=target;
    wet=x=>{
     const cur=Math.max(floorLvl,env(x)*.75);
     const gain=clamp(1+((target-cur)/cur)*(.25+b*.55+d*.32)*(1-c*.32),0.35,2.2);
     return clamp(wave(x)*gain*outTrim,-0.96,0.96);
    };
    extraLayers=[layer(x=>target,'Target',amber,.72,{dash:true}),layer(x=>-target,'−Target',amber,.72,{dash:true})];
    break;
   }
   case 'breath':{
    const fMult=180+d*280;
    const bNoise=x=>(Math.sin(x*fMult+t*9)*.45+Math.sin(x*(fMult*1.65)-t*7)*.35+(rnd(Math.floor(x*140)+Math.floor(t*10)*19)-.5)*.45)*q(x)*.44;
    dry=x=>wave(x)+bNoise(x);
    const atten=clamp(a*b*(.55+.20*c+.15*(1-e)+.15*f0),0,0.96);
    wet=x=>wave(x)+bNoise(x)*(1-atten);
    break;
   }
   case 'declick':{
    const clickRate=0.0045+b*.006+(1-d)*.004;
    const spike=x=>markers.reduce((acc,m,idx)=>acc+(idx%2?-1:1)*gauss(x,m,clickRate)*.86,0);
    dry=x=>clamp(wave(x)+spike(x),-0.98,0.98);
    const fixEff=clamp(a*c*(0.72+e*0.28),0,0.98);
    const presGain=0.86+f0*0.22;
    wet=x=>clamp(wave(x)*presGain+spike(x)*(1-fixEff),-0.98,0.98);
    break;
   }
   case 'deplosive':{
    const boom=x=>Math.sin(x*(18+a*18)+phaseT*.4)*q(x)*.68;
    dry=x=>clamp(wave(x)+boom(x),-0.98,0.98);
    const cutEff=clamp(b*c*(.45+.22*a+.18*d+.15*e+.10*(1-f0)),0,0.98);
    wet=x=>clamp(wave(x)+boom(x)*(1-cutEff),-0.98,0.98);
    break;
   }
   case 'maximizer':{
    const ceil=clamp(Math.pow(10,B/20)*(.86-e*.08),0.14,0.92);
    symRail=ceil;
    const drive=1+a*4.8;
    const charHard=0.95+f0*0.95;
    const transLift=1+d*.22;
    wet=x=>soft(wave(x)*drive*transLift/ceil,charHard)*ceil*(1-.08*c*Math.sin(x*5+t)**2);
    extraLayers=[layer(x=>ceil,'+Ceiling',amber,.72,{dash:true}),layer(x=>-ceil,'−Ceiling',amber,.72,{dash:true})];
    break;
   }
   case 'restore':{
    const hum=x=>Math.sin(x*38+t*2)*.14;
    const hiss=x=>(rnd(Math.floor(x*160)+Math.floor(t*12)*13)-.5)*.22;
    dry=x=>clamp(wave(x)*(1-.76*q(x))+hum(x)+hiss(x),-0.96,0.96);
    const cleanAmt=clamp(a*.68+b*.14+c*.16,0,0.98);
    wet=x=>clamp(lerp(dry(x),wave(x)*(0.88+f0*0.22),cleanAmt)-hum(x)*d*.75-hiss(x)*e*.75,-0.96,0.96);
    break;
   }
   case 'declip':{
    const thr=.16+a*.46;
    const mk=Math.pow(10,(D||0)/24);
    symRail=thr;
    const unclipped=x=>clamp(wave(x)*1.65*(1+e*.18*Math.sin(x*42)),-0.96,0.96);
    dry=x=>clamp(unclipped(x),-thr,thr);
    wet=x=>soft(lerp(dry(x),unclipped(x),b*c)*mk,0.85+f0*0.8);
    extraLayers=[layer(x=>thr,'Clip ceiling',coral,.72,{dash:true}),layer(x=>-thr,'−Clip',coral,.72,{dash:true})];
    break;
   }
   case 'isolate':{
    const noise=x=>(rnd(Math.floor(x*180)+Math.floor(t*14)*23)-.5)*(.34+b*.32);
    const rumble=x=>Math.sin(x*14+t)*.14;
    dry=x=>clamp(wave(x)+noise(x)+rumble(x),-0.96,0.96);
    const floorGate=1-f0*0.35;
    wet=x=>clamp(wave(x)*(0.90+.10*c+.18*e)+noise(x)*(1-a)*floorGate+rumble(x)*(1-d),-0.96,0.96);
    break;
   }
   default:{ // smart-dynamics
    const ceil=.26+b*.38+f0*.18;
    symRail=ceil;
    const punchBoost=1+d*0.35;
    const glueAmt=0.90+e*0.75;
    wet=x=>soft(wave(x)*(1+a*1.4)*punchBoost/ceil,glueAmt)*ceil*(1-c*.08*Math.cos(x*6+t*2));
    extraLayers=[layer(x=>ceil,'Target dyn',amber,.72,{dash:true}),layer(x=>-ceil,'−Target',amber,.72,{dash:true})];
    break;
   }
  }
  return paths([layer(dry,'Raw',dim,-.50,{dash:true}),layer(compare?dry:wet,'Wet',col,.34),...extraLayers],{markers,mid:0,symRail});
 }

 // 6. MODULATION & TIME WAVEFORMS (ALL SYNCHRONIZED WITH LIVE t!)
 if(k==='doubler'||k==='chorus'||k==='vibrato'||k==='tremolo'||k==='ringmod'||k==='lofi'||k==='scope'||k==='transform'||k==='autopan'||k==='crusher'){
  let fn=wave,g=null,l='Wet',m='Layer 2';
  switch(k){
   case 'doubler':{
    const spread=0.45+d*0.75;
    const toneScale=0.84+e*0.32;
    const fb=f0*0.24;
    fn=x=>clamp((w(x-a*.085*spread,phaseT+.22+b*1.1)+fb*w(x-a*.14,phaseT))*toneScale,-0.96,0.96);
    g=x=>clamp((w(x+a*.085*spread,phaseT-.22-b*1.1)+fb*w(x+a*.14,phaseT))*(.35+.65*c)*toneScale,-0.96,0.96);
    l='Dub Left';m='Dub Right';break;
   }
   case 'chorus':{
    const vCount=Math.max(2,Math.round(D||4));
    const fb=e*0.28;
    const wid=0.45+f0*0.75;
    fn=x=>lerp(wave(x),clamp(w(x+Math.sin(t*(.6+a*4)+x*(3.5+vCount*.45))*b*.055*wid,phaseT+.18)+fb*w(x-.04,phaseT),-0.96,0.96),c);
    g=x=>lerp(wave(x),clamp(w(x-Math.sin(t*(.6+a*4)+x*(3.5+vCount*.45)+1.8)*b*.055*wid,phaseT-.22)-fb*w(x+.04,phaseT),-0.96,0.96),c);
    l='Chorus L';m='Chorus R';break;
   }
   case 'vibrato':{
    const riseEnv=x=>clamp(x/(0.05+d*0.55),0.15,1);
    const shapeMix=x=>lerp(Math.sin(x),Math.tanh(Math.sin(x)*2.4),e);
    const stPhase=f0*1.4;
    fn=x=>lerp(wave(x),w(x,phaseT+(b*2.6)*riseEnv(x)*shapeMix(t*(1+a*5)+x*12)),c);
    g=x=>shapeMix(t*(1+a*5)+x*12+stPhase)*b*.32*riseEnv(x);
    l='FM wave';m='Pitch LFO';break;
   }
   case 'tremolo':{
    const sym=0.15+d*0.70;
    const ph=e*tau;
    const smoothK=lerp(3.5,1.1,f0);
    const lfo=x=>{
     const cyc=((t*(1+a*6)+x*10+ph)/tau)%1;
     const pos=cyc<0?cyc+1:cyc;
     const tri=pos<sym?pos/sym:(1-pos)/(1-sym);
     const sq=pos<sym?1:0.06;
     return lerp(tri,Math.tanh((sq-.5)*smoothK)*.5+.5,c);
    };
    g=x=>.12+.52*(1-b+b*lfo(x));
    fn=x=>wave(x)*(1-b+b*lfo(x));
    l='AM out';m='LFO pulse';break;
   }
   case 'ringmod':{
    const lfoMod=x=>1+e*0.35*Math.sin(t*(.5+d*5)+x*5);
    const car=x=>{
     const s0=Math.sin(x*(18+a*74)*lfoMod(x)+t*3.2);
     return lerp(s0,Math.sign(s0)*Math.pow(Math.abs(s0),0.45),f0);
    };
    fn=x=>lerp(wave(x),wave(x)*car(x)*(.4+.85*b),c);
    g=x=>car(x)*.32;
    l='Ring out';m='Carrier';break;
   }
   case 'lofi':{
    const wow=x=>Math.sin(x*13+t*1.9)*a*.035+Math.sin(x*41+t*5.4)*d*.018;
    const crackle=x=>b*(rnd(Math.floor(x*150)+Math.floor(t*12)*31)-.5)*(.22+f0*.18);
    const toneScale=0.72+e*0.34;
    fn=x=>clamp(soft(w(x+wow(x),phaseT)*(1.1+c*.7+f0*.35),1.25)*(.92-c*.16)*toneScale+crackle(x),-0.96,0.96);
    l='LoFi out';break;
   }
   case 'scope':{
    const trigJitter=(1-c)*Math.sin(t*3.2)*.55;
    const scale=.40+a*1.75;
    const gain=.34+b*.76*(0.82+e*0.28);
    const lrPhase=(D||32)/180*Math.PI;
    const yOff=(f0-.5)*.34;
    fn=x=>clamp(w(x*scale,t*.9+trigJitter)*gain+yOff,-0.96,0.96);
    g=x=>clamp(w(x*scale+.028,t*.9+trigJitter-lrPhase)*gain-yOff,-0.96,0.96);
    l='Left (L)';m='Right (R)';break;
   }
   case 'transform':{
    const pitchScale=.55+a*1.25;
    const robot=d;
    const glideSmooth=1-e*0.28;
    const genderShift=(f0-.5)*.22;
    fn=x=>{
     const shifted=w(x*pitchScale*glideSmooth,phaseT*(.6+a*.8));
     const rob=Math.sin(x*42+t*2.4)*Math.abs(env(x))*.72;
     return lerp(wave(x),lerp(shifted,rob,robot*.65),c);
    };
    g=x=>-.35+.78*lobes(x,(b-.5)*.22+genderShift);
    l='Pitch out';m='Formant curve';break;
   }
   case 'autopan':{
    const panPhase=t*(.5+a*4.5)+c*tau;
    const shapeAmt=d;
    const widthScale=0.35+e*0.65;
    const centerOff=(f0-.5)*0.65;
    const panCurve=x=>{
     const s0=Math.sin(panPhase+x*4.2);
     const shaped=lerp(s0,Math.tanh(s0*3.2),shapeAmt);
     return clamp(shaped*b*widthScale+centerOff,-1,1);
    };
    fn=x=>wave(x)*Math.cos((panCurve(x)*.5+.5)*Math.PI/2);
    g=x=>wave(x)*Math.sin((panCurve(x)*.5+.5)*Math.PI/2);
    const orb=clamp(Math.sin(panPhase)*b*widthScale+centerOff,-1,1);
    return paths([layer(compare?wave:fn,'Left',col,.14),layer(compare?wave:g,'Right',purple,.54),layer(x=>panCurve(x)*.48,'Pan LFO',cyan,-.55,{dash:true})],{orbit:true,orb,mid:0});
   }
   case 'crusher':{
    const bits=Math.min(10,Math.max(2,Math.round(A)));
    const qLevels=Math.max(2,Math.pow(2,bits-1));
    const step=clamp(1/(110/(1+B*.42)),0.008,0.16);
    const driveGain=1+e*1.4;
    const lpfSmooth=0.65+f0*0.35;
    fn=x=>{
     const jOff=(rnd(Math.floor(x*80)+11)-.5)*d*step*.65;
     const sx=Math.floor((x+jOff)/step)*step;
     const held=clamp(wave(sx)*driveGain,-1,1);
     const quant=Math.round(held*qLevels)/qLevels;
     const filtered=lerp(wave(sx),quant,lpfSmooth);
     return lerp(wave(x),filtered,c);
    };
    l='Crushed';break;
   }
  }
  return paths([layer(wave,'Raw',dim,-.54,{dash:true}),layer(compare?wave:fn,l,col,.36),...(g?[layer(compare?wave:g,m,purple,.74)]:[])],{mid:0,steps:k==='crusher'?160:104});
 }

 // 7. SPECTRAL FILTER / COMB / PHASER / FORMANT / RESONATOR / REFERENCE / MASTER AI
 if(k==='flanger'||k==='phaser'||k==='filter'||k==='formant'||k==='resonator'||k==='reference'||k==='master-ai'){
  let dry=x=>.48,fn;
  if(k==='flanger'){
   const depthAmt=0.10+d*0.52;
   const manualOff=0.0004+e*0.0045;
   const phRad=(F||90)/180*Math.PI;
   const delaySec=(.0005+c*.0055+manualOff)*(1+depthAmt*Math.sin(t*(.5+a*4.2)));
   fn=x=>{
    const hz=20*Math.pow(1000,x);
    const comb=Math.cos(tau*hz*delaySec+phRad);
    return clamp(.50+(.22+.24*b)*comb*(.65+.35*b),0.04,0.96);
   };
  }else if(k==='phaser'){
   const stages=Math.max(1,Math.round(B/2));
   const centerX=normFreq(D||920);
   const depthAmt=0.04+e*0.16;
   const spreadSpan=0.25+f0*0.58;
   const sweep=depthAmt*Math.sin(t*(.35+a*3.5));
   fn=x=>{
    let v=.66;
    for(let i=0;i<stages;i++){
     const rel=(i/(Math.max(1,stages-1))-.5)*spreadSpan;
     const pos=clamp(centerX+rel+sweep,0.06,0.94);
     v-=notch(x,pos,.28+c*.24,.022);
     v+=notch(x,pos+.036,.07*c,.028);
    }
    return clamp(v,0.05,0.96);
   };
  }else if(k==='filter'){
   const envSwing=(e-.5)*.28*Math.sin(t*2.4+sig);
   const cut=clamp(normFreq(A)+envSwing,0.04,0.96);
   const driveLift=1+d*0.26;
   fn=x=>{
    const wetV=clamp((.72*(1-sigmoid((x-cut)*(8+34*c)))+gauss(x,cut,.030)*b*.58)*driveLift,0.03,0.97);
    return lerp(0.50,wetV,f0);
   };
  }else if(k==='formant'){
   const bw=1.35-b*.65;
   const throatShift=(d-.5)*.16;
   const brightTilt=(e-.5)*.22;
   const resScale=0.68+f0*0.52;
   dry=x=>lobes(x,0,1);
   fn=x=>clamp(lerp(dry(x),.08+(.80+.16*b)*resScale*lobes(x,(a-.5)*.26+throatShift,bw)+brightTilt*(x-.45),c),0.03,0.97);
  }else if(k==='resonator'){
   const f0Hz=A;
   const qWidth=Math.max(0.012,.038-b*.023);
   const spreadSemis=(D||0)/12;
   const inharm=e*0.18;
   fn=x=>{
    const resV=clamp(.11+Array.from({length:6},(_,i)=>{
     const modeFreq=f0Hz*Math.pow(i+1,1+inharm)*Math.pow(2,spreadSemis*(i/5));
     const modeX=normFreq(modeFreq);
     const damp=Math.pow(1-c*.55,i);
     return notch(x,modeX,(.26+b*.56)*damp,qWidth);
    }).reduce((acc,v)=>acc+v,0),0.04,0.97);
    return lerp(0.45,resV,f0);
   };
  }else if(k==='reference'){
   dry=ref;
   const sm=0.45+d*0.55;
   const loW=(E||0)/24, airW=(F||0)/24;
   fn=x=>clamp(lerp(h(x,.34+c*.23),ref(x)+(a-.5)*.24,b*sm)+loW*gauss(x,.18,.15)+airW*gauss(x,.82,.16),0.04,0.97);
  }else{ // master-ai
   dry=ref;
   const bassW=(D||0)/24, airL=(E||0)/24, glue=0.65+f0*0.45;
   fn=x=>clamp(lerp(ref(x),.68-.26*x+.13*Math.cos(x*6+b*2.6),c*glue)+(a-.5)*.18+bassW*gauss(x,.16,.16)+airL*gauss(x,.84,.16),0.04,0.97);
  }
  const activeFn=compare?dry:fn;
  const phaseFn=x=>{
   const dx=0.014;
   return clamp((activeFn(clamp(x+dx))-activeFn(clamp(x-dx)))/(2*dx)*0.24,-0.9,0.9);
  };
  return paths(p(dry,activeFn),{min:0,max:1,bands:k==='filter'?[normFreq(A)]:[],phaseFn,fftSculpt:activeFn});
 }

 // 8. LINEAR PHASE FIR IMPULSE (Symmetric pre-ringing & post-ringing)
 if(k==='linear'){
  const gainSign=C>=0?1:-1;
  const gainMag=.38+.62*(Math.abs(C)/12);
  const cutoffCycles=18+normFreq(A)*(62+e*32);
  const tapDecay=.012+.14*(1-b)+d*.04;
  const preWt=0.35+f0*0.95;
  const fn=x=>{
   const dd=(x-.5)*cutoffCycles;
   const sinc=Math.abs(dd)<1e-6?1:Math.sin(dd)/dd;
   const win=Math.exp(-Math.abs(dd)*tapDecay);
   const asym=x<.5?preWt:1;
   return clamp(sinc*win*asym*.82*gainMag*gainSign,-0.96,0.96);
  };
  return paths([
   layer(x=>Math.abs(x-.5)<.011?.74:0,'Clean hit',dim,-.36,{dash:true,steps:160}),
   layer(compare?x=>Math.abs(x-.5)<.011?.74:0:fn,'FIR ring',col,.26,{steps:170})
  ],{bands:[.50],mid:0});
 }

 // 9. SPATIAL STEREO / VECTORSCOPE / MULTIBAND STEREO (True Mid/Side Goniometer Math)
 if(k==='stereo'||k==='vector'||k==='multi-stereo'){
  const points=[];
  const layerCount=k==='multi-stereo'?3:1;
  const ptCount=k==='vector'?Math.round(90+b*110):150;
  let corrSum=0;
  const rotRad=k==='stereo'?(F||0)/180*Math.PI:0;
  const cRot=Math.cos(rotRad), sRot=Math.sin(rotRad);
  const sideGainScale=k==='stereo'?Math.pow(10,(E||0)/24):k==='multi-stereo'?Math.pow(10,(F||0)/24):1;
  const zoomScale=k==='vector'?clamp((D||100)/100,0.5,1.8):1;
  const vecBal=k==='vector'?(e-.5)*0.9:0;
  const vecFoc=k==='vector'?f0:0.5;
  for(let j=0;j<layerCount;j++){
   const width=compare?.50:(k==='multi-stereo'?n[j]:a);
   const phaseRad=k==='vector'?(compare?0:(C/180)*Math.PI):(.42+j*.25);
   const balance=k==='stereo'?(compare?0:(b-.5)*1.2):vecBal;
   const focus=k==='stereo'?(compare?.5:c):vecFoc;
   const monoTight=k==='stereo'?(1-d*0.32):1;
   const bandSpread=k==='multi-stereo'?(j===0?(.32+d*.25):j===2?(.45+e*.25):.50):.52;
   for(let i=0;i<ptCount;i++){
    const age=i/Math.max(1,ptCount-1);
    const u=t*2.4-age*6.2+j*1.7;
    const amp=clamp((.26+.68*Math.abs(Math.sin(u*.43+j*.9)))*(.5+.5*rnd(i+j*31))*(1+imp*.35),0.1,1.0);
    const L=Math.sin(u*2.1+Math.sin(u*.7)*.6)*amp;
    const R=Math.sin(u*2.1+Math.sin(u*.7)*.6+phaseRad)*amp;
    const mid=(L+R)*0.707*(.72+focus*.32)*zoomScale;
    const side=(L-R)*0.707*(k==='vector'?(.45+width*.78):(width*1.38))*sideGainScale*monoTight*zoomScale;
    const sx0=side+balance*.42, sy0=mid;
    const rx=sx0*cRot-sy0*sRot, ry=sx0*sRot+sy0*cRot;
    const x=clamp(rx,-0.95,0.95);
    const y=clamp(ry,-0.95,0.95);
    const z=layerCount===3?(j-1)*bandSpread+(age-.5)*.28:(age-.5)*1.15;
    corrSum+=(mid*mid-side*side)/(mid*mid+side*side+1e-4);
    points.push({x,y,z,age,alpha:clamp((1-age*.72)*(.32+amp*.68),0.12,0.98),color:layerCount===3?[amber,mint,purple][j]:col});
   }
  }
  const correlation=clamp(corrSum/Math.max(1,points.length),-1,1);
  return {
   type:'cloud',points,...meta,correlation,ring:true,
   labels:k==='multi-stereo'?['Low (Mono/Wide)','Mid','High']:['Mid / Side Scope','Time depth']
  };
 }

 // 10. SIGNAL CHAINS (Channel Strip, Mix Assistant, Legacy Vocal Rack)
 if(k==='chain'||k==='mix-assistant'||k==='legacy'){
  const limDb=k==='legacy'?Number(C??-6.5):-6.5;
  const mackieDb=k==='legacy'?Number(B??3):3;
  const limStr=(limDb>=0?'+':'')+limDb.toFixed(1);
  const mackieStr=(mackieDb>=0?'+':'')+mackieDb.toFixed(1)+' dB';
  const stageDefs=k==='legacy'
   ?[
     {name:'Center',full:'Center Wave',path:'Amplitude > Amplify',spec:'Amplify · DC Balance',sig:'center'},
     {name:'Comp 8:1',full:'VocalComp 8:1',path:'Amplitude > Dynamics',spec:`Dynamics · Fast Attack (${A>=0?'+':''}${A.toFixed(1)} dB)`,sig:'comp'},
     {name:'Tight Rev',full:'Tight & Close',path:'Delay FX > Reverb',spec:`Reverb · Smooth 0% (${Math.round(D)}%)`,sig:'reverb'},
     {name:'FFT Wide',full:'Heavy & Wide',path:'Filters > FFT Filter',spec:'FFT · Gaussian Window',sig:'fft-wide'},
     {name:'SpitClear',full:'SpitClear',path:'Filters > Graphic EQ',spec:`Graphic EQ · Clarity (${Math.round(E)}%)`,sig:'geq'},
     {name:'Mackie Hi',full:'Mackie High',path:'Filters > Parametric EQ',spec:`Parametric EQ · Boost (${mackieStr})`,sig:'mackie'},
     {name:'No Rumble',full:'Kill Mic Rumble',path:'Filters > FFT Filter',spec:'FFT · Mic Rumble Cut',sig:'rumble'},
     {name:'Hiss Cut',full:'High Hiss Cut',path:'Noise Reduction > Hiss',spec:`Noise Reduction · High Hiss (${Math.round(F)}%)`,sig:'hiss'},
     {name:'Norm 70%',full:'Normalize 70%',path:'Amplitude > Normalize',spec:'Amplitude · 70% Peak',sig:'norm'},
     {name:`Limit ${limStr}`,full:'Hard Limiting',path:'Amplitude > Hard Limiting',spec:`Max Amplitude ${limStr} dB`,sig:'limit'}
    ]
   :k==='mix-assistant'
   ?['Raw','Read','EQ','Smash','Width','Check'].map(name=>({name}))
   :['Input','High pass','EQ','Comp','Output'].map(name=>({name}));
  const pulseAt=(i)=>.10*Math.sin(t*2.8-i*.55)+imp*.36*Math.exp(-Math.abs(i/Math.max(1,stageDefs.length-1)-(1-clamp(imp)))*2.4);
  const nodes=stageDefs.map((st,i)=>{
   let baseLvl=.45;
   if(k==='chain'){
    const map=[
     clamp(.38+d*.48),
     clamp(.28+a*.62),
     clamp(.32+Math.abs(b-.5)*.85+e*.28),
     clamp(.24+c*.68),
     clamp(.48-(c*.18)+(b-.5)*.20+(f0-.5)*.45)
    ];
    baseLvl=map[i]??.5;
   }else if(k==='mix-assistant'){
    const map=[.58+e*.22,.48+f0*.28,.22+a*.72,.22+b*.72,.22+c*.72,clamp(.35+d*.56)];
    baseLvl=map[i]??.5;
   }else{
    const map=[
     .48+a*.22,
     .34+a*.54,
     .24+d*.62,
     .44+b*.28+d*.10,
     .24+e*.64,
     .24+b*.66,
     .54+(1-a)*.12,
     .26+f0*.62,
     .70+(c-.46)*.18,
     clamp(.26+c*.66,.18,.92)
    ];
    baseLvl=map[i]??.5;
   }
   const lvl=compare?.30+pulseAt(i)*.4:clamp(baseLvl+pulseAt(i),0.12,0.96);
   return {...st,level:lvl,color:[cyan,col,purple,amber][i%4]};
  });
  return {type:'chain',nodes,...meta,labels:['Chain flow','Live hit']};
 }

 // 11. MULTI-LANE ALIGNMENT & STEM SEPARATOR
 if(k==='align'||k==='stems'){
  if(k==='align'){
   const maxShift=.12*b;
   const tightScale=1-e*0.35;
   const residualShift=compare?maxShift:maxShift*(1-a)*tightScale;
   const refAnchors=[.17,.38,.62,.82];
   const smoothFactor=.65+.35*c;
   const takeAnchors=refAnchors.map((x,idx)=>clamp(x+residualShift*smoothFactor*(idx%2?0.95:-0.85),0.08,0.94));
   const pitchTight=58+(1-d)*18;
   const lvlMatch=0.68+f0*0.34;
   const syllablesAt=(x,anchors,freqMul=58,ampScale=1)=>Math.abs(
    anchors.reduce((acc,pos,idx)=>acc+[.88,.95,.90,.78][idx]*gauss(x,pos,[.046,.050,.052,.044][idx]),0)
    *(.65+.35*Math.sin(x*freqMul+phaseT))*ampScale
   );
   return {
    type:'lanes',...meta,
    lanes:[
     {label:'Ref Take',color:cyan,fn:x=>syllablesAt(x,refAnchors,58,1)},
     {label:'Dub Take',color:pink,fn:x=>syllablesAt(x,takeAnchors,pitchTight,lvlMatch)}
    ],
    markers:refAnchors,
    takeMarkers:takeAnchors,
    labels:['Pocket locks','Take align']
   };
  }
  const iso=compare?0.35:a;
  const leak=compare?0.55:b*.42;
  const voxFn=x=>Math.abs((.85*gauss(x,.20,.08)+.95*gauss(x,.54,.09)+.78*gauss(x,.84,.07))*(.65+.35*Math.sin(x*46+phaseT)));
  const drmFn=x=>Math.abs((.98*gauss(x,.10,.016)+.86*gauss(x,.34,.014)+.94*gauss(x,.60,.016)+.90*gauss(x,.86,.015))*(.75+.25*Math.sin(x*95+phaseT*1.6)));
  const basFn=x=>Math.abs((.55+.36*Math.sin(x*9+phaseT*.5)+.18*Math.cos(x*16-phaseT*.3))*.75);
  const othFn=x=>Math.abs((.34+.38*Math.sin(x*18-phaseT*.7)**2+.22*Math.cos(x*31+phaseT))*.72);
  const raw=[voxFn,drmFn,basFn,othFn];
  const stemTrims=[clamp((D||100)/100,0.1,1.5),clamp((E||100)/100,0.1,1.5),clamp((F||100)/100,0.1,1.5),1];
  const mixScale=.45+.55*c;
  const lanes=['Vox','Drums','808 / Bass','Keys & FX'].map((label,j)=>({
   label,color:[cyan,pink,amber,purple][j],
   fn:x=>{
    const own=raw[j](x)*(.55+.45*iso)*stemTrims[j];
    const bleed=raw[(j+1)%4](x)*leak*(1-iso*.55);
    return clamp((own+bleed)*mixScale,0,0.98);
   }
  }));
  return {type:'lanes',lanes,markers:[],...meta,labels:['Split stems','Live energy']};
 }

 // 12. SPECTROGRAM & GRANULAR
 if(k==='grains'||k==='spectrogram'){
  const chunks=[];
  if(k==='grains'){
   const amount=Math.round(14+b*40);
   const pitchOff=(d-.5)*0.42;
   const jitterAmt=e;
   const revProb=f0;
   for(let i=0;i<amount;i++){
    const speed=.06+.09*rnd(i+3);
    const isRev=rnd(i+29)<revProb;
    const rawLife=(rnd(i+11)+t*speed)%1;
    const life=isRev?(1-rawLife):rawLife;
    const hann=Math.sin(life*Math.PI);
    const gx=clamp(life+(rnd(i+41)-.5)*jitterAmt*0.14,0.03,0.97);
    const pitchSpread=(rnd(i+7)-.5)*(.25+c*.75);
    const gy=clamp(.5+pitchSpread+pitchOff,0.06,0.94);
    const stereoZ=(rnd(i+18)-.5)*(.2+c*.85);
    const strength=clamp((.22+.78*hann)*(.55+.45*rnd(i+5)),0.08,0.98);
    chunks.push({
     x:gx,y:gy,z:stereoZ,phase:life,
     w:.022+a*.095,h:.045+strength*.065,
     alpha:compare?strength*.32:strength,
     color:isRev?pink:[cyan,purple,col][i%3]
    });
   }
   return {type:'tiles',chunks,...meta,labels:['Grains (Hann cloud)','Time / pitch / width']};
  }
  const cols=24,rowsCount=12;
  const scroll=t*(.35+b*.85);
  const floorCut=clamp((C+100)/80,0,0.85)*.38;
  const tiltSlope=(D||0)/14;
  const gainLift=Math.pow(10,(E||0)/24);
  const detailSharp=0.75+f0*0.55;
  for(let r=0;r<rowsCount;r++){
   const gy=r/(rowsCount-1);
   for(let c0=0;c0<cols;c0++){
    const gx=(c0+.5)/cols;
    const tx=gx*(3.2+b*4.5)+scroll;
    let energy=0;
    if(profile==='Drums'){
     const beat=Math.pow(Math.max(0,Math.sin(tx*2.4)),6);
     const hat=Math.pow(Math.max(0,Math.cos(tx*4.8)),8);
     energy=beat*(.88*gauss(gy,.16,.20/detailSharp)+.48*gauss(gy,.55,.32))+hat*.72*gauss(gy,.82,.18)+.14*Math.sin(tx+gy*5)**2;
    }else if(profile==='Vocal'){
     const f1=.24+.06*Math.sin(tx*1.1),f2=.48+.08*Math.cos(tx*.9),f3=.72+.05*Math.sin(tx*1.4);
     energy=(.85*gauss(gy,f1,.12/detailSharp)+.66*gauss(gy,f2,.11/detailSharp)+.40*gauss(gy,f3,.10))*(.45+.55*Math.sin(tx*1.6)**2);
    }else{
     energy=.72*gauss(gy,.18,.18)+.55*gauss(gy,.46,.22/detailSharp)*(.5+.5*Math.sin(tx*1.4))+.42*gauss(gy,.76,.18)*(.4+.6*Math.cos(tx*2.1)**2);
    }
    const shaped=clamp(((energy+tiltSlope*(gy-.45))*gainLift-floorCut+imp*.38*gauss(gx,1-clamp(imp)*.75,.14))*(.75+a*1.15),0.02,0.98);
    chunks.push({
     x:gx,y:gy,z:.08+shaped*.82,w:1/cols*.48,h:1/rowsCount*.82,
     alpha:compare?shaped*.30:shaped,
     color:shaped>.68?cyan:shaped>.35?purple:blue
    });
   }
  }
  return {type:'tiles',chunks,cols,rows:rowsCount,...meta,labels:['Energy (dB)','Freq over time']};
 }

 // 13. SHIMMER & DEREVERB
 if(k==='shimmer'||k==='dereverb'){
  const tailDecay=k==='shimmer'?(.8+(1-b)*4.6):(1.0+(1-a)*4.2);
  const directFn=x=>clamp(Math.max(0,(.65+.25*Math.sin(x*52+phaseT))*Math.exp(-x*tailDecay)*(1+imp*.45)),0.01,0.98);
  if(k==='dereverb'){
   const erCut=1-d*0.38;
   const loCutLift=0.88+e*0.18;
   const smTail=0.75+f0*0.45;
   const dryFn=x=>clamp(directFn(x)*Math.exp(-x*(2.5+b*9.5*smTail))*(.55+.45*c)*(x<.22?erCut:1)*loCutLift,0.01,0.96);
   return paths(p(directFn,compare?directFn:dryFn),{min:0,max:1});
  }
  const pitchLift=.16*a;
  const preDel=0.02+d*0.14;
  const dampScale=1-e*0.42;
  const diffFreq=1.5+f0*3.2;
  return tracks([
   [directFn,'Direct',dim,-.58],
   ...[1,2,3,4].map(j=>[
    x=>compare?0:(x>preDel+j*.06?clamp(directFn(x-(preDel+j*.06))*Math.exp(-j*(.20+(1-dampScale)*.28))*c*(.78+.22*Math.sin(x*tau*(diffFreq+j*1.2)+t*1.6))+pitchLift*j*.11*Math.exp(-x*(2.0+e*1.4)),0,0.98):0),
    `+${Math.round(A*j*.5)} st layer ${j}`,
    [col,purple,cyan,mint][j-1],
    j*.34-.42
   ])
  ],{min:0,max:1});
 }

 // 14. SPECTRUM & LOUDNESS
 if(k==='spectrum'||k==='loudness'){
  if(k==='loudness'){
   const normLufs=lufs=>clamp((lufs+36)/36,0.03,0.97);
   const targetLufs=A;
   const targetY=normLufs(targetLufs);
   const tpOffset=(D??-1)*0.45;
   const lraScale=0.55+e*0.95;
   const gateLift=(f0-.5)*2.2;
   const momFn=x=>clamp(normLufs(targetLufs+1.5+tpOffset+Math.sin(x*13+t*1.1)*(3.5+4.5*c)*lraScale+Math.cos(x*29-t*.7)*2.2+imp*6.2*Math.exp(-(1-x)*3)),0.05,0.96);
   const shortSmooth=1/(1+b*2.6);
   const shortFn=x=>clamp(normLufs(targetLufs+.4+Math.sin(x*8+t*.65)*(2.8+2.6*c)*shortSmooth*lraScale),0.05,0.96);
   const intFn=x=>clamp(normLufs(targetLufs-.4+gateLift+Math.sin(x*3.5+t*.2)*.9),0.05,0.96);
   const curMom=(momFn(1)*36-36).toFixed(1);
   const curShort=(shortFn(1)*36-36).toFixed(1);
   const curInt=(intFn(1)*36-36).toFixed(1);
   return paths([
    layer(momFn,'Momentary',col,.55),
    layer(shortFn,'Short term',purple,.15),
    layer(intFn,'Integrated',cyan,-.28),
    layer(x=>targetY,'Target LUFS',amber,-.58,{dash:true})
   ],{min:0,max:1,lufsReadout:`M ${curMom}  ·  S ${curShort}  ·  I ${curInt} LUFS`});
  }
  const floorLift=(1-c)*.14;
  const tiltSlope=(d-.5)*.24;
  const peakHoldBoost=e*.09;
  const detailFreq=14+f0*14;
  return paths(Array.from({length:9},(_,j)=>layer(
   x=>{
    const smoothNoise=(1-a)*.20*(rnd(Math.floor(x*(48+(1-a)*80))+j*31)-.5);
    const waveMod=.09*Math.sin(x*(detailFreq-4*b)+t*1.15-j*.55);
    const decayDrop=j*(.014+(1-b)*.024);
    return clamp(ref(x)+smoothNoise+waveMod-decayDrop+floorLift+tiltSlope*(x-.45)+(j===0?peakHoldBoost:0),0.03,0.97);
   },
   j===0?'Live':'Trail '+j,j===0?col:purple,.78-j*.21,{alpha:1-j*.09,steps:96}
  )),{min:0,max:1,frontOnly:2});
 }

 // 15. DIALS (Phase Meter & Tuner)
 if(k==='phase'||k==='tuner'){
  if(k==='phase'){
   const sideTrimRad=((E||0)/24)*0.32;
   const phaseRad=clamp((A/180)*Math.PI+sideTrimRad,0,Math.PI);
   const subLock=1-d*0.25;
   const jitter=(1-b)*.08*Math.sin(t*(2.2+(1-c)*2.5));
   const alertThr=(F??-20)/100;
   const corr=compare?1:clamp(Math.cos(phaseRad*subLock)+jitter,-1,1);
   return {
    type:'dial',...meta,amount:corr,phaseDeg:compare?0:A,alertThr,
    readout:(corr>=0?'+':'')+corr.toFixed(2),
    subLabel:corr>0.35?'MONO / LOCKED':corr>=alertThr?'WIDE STEREO':'OUT OF PHASE',
    labels:['Correlation (−1..+1)','Phase angle']
   };
  }
  const drift=Math.sin(t*(1.0+e*2.4))*(1-c)*.16;
  const calOffset=(A-440)/55;
  const gateScale=0.82+f0*0.24;
  const dev=compare?0:clamp((B/50+drift+calOffset)*gateScale,-1,1);
  const cents=Math.round(dev*50);
  const trSemi=Math.round(D||0);
  const noteIdx=((9+trSemi)%12+12)%12;
  const oct=4+Math.floor((9+trSemi)/12);
  return {
   type:'dial',...meta,amount:dev,calHz:A,cents,
   readout:(cents>0?'+':'')+cents+' ¢',
   noteLabel:`${DSP_NOTES[noteIdx]}${oct}  ·  ${Math.round(A)} Hz`,
   subLabel:Math.abs(cents)<=5?'LOCKED IN':cents>0?'SHARP':'FLAT',
   labels:['Pitch drift','Tune ref']
  };
 }

 // 16. SAMPLE MATCH (Perceptual Distance Space)
 if(k==='matches'){
  const items=[
   {name:'Neon Keys',feats:[.78,.86,.62,.90,.54,.46],color:cyan},
   {name:'Dust Kit',feats:[.91,.42,.74,.48,.88,.82],color:col},
   {name:'808 Sub',feats:[.64,.82,.58,.86,.62,.52],color:amber},
   {name:'Velvet Vox',feats:[.56,.75,.89,.76,.44,.72],color:pink}
  ];
  const rowsOut=items.map((it,i)=>{
   const wSum=(it.feats[0]*a+it.feats[1]*b+it.feats[2]*c+it.feats[3]*d+it.feats[4]*e+it.feats[5]*f0)/Math.max(0.2,a+b+c+d+e+f0);
   const pulse=.02*Math.sin(t*1.5+i*1.4);
   const score=clamp(wSum*.88+.10-(compare?.14:0)+pulse,0.08,0.99);
   return {name:it.name,score,color:it.color,feats:it.feats};
  });
  return {type:'scores',rows:rowsOut,weights:[a,b,c,d,e,f0],...meta,labels:['Vibe match','Ref loop']};
 }

 throw Error('Unknown scene '+k);
}

function build4DSlices(s,vals,t,profile,compare,impulse=0){
 const slices=[], kModel=s.model;
 const baseVals=s.controls.map((r,i)=>vals[i]??r.value);
 for(let k=4;k>=0;k--){
  const u=(4-k)/4;
  const dtSlice=k*0.24;
  const tSlice=Math.max(0,t-dtSlice);
  const v=[...baseVals];
  if(!compare){
   if(kModel==='cymatics'){
    v[2]=clamp(baseVals[2]+lerp(-0.55,0.55,u),-1,1);
    v[1]=lerp(baseVals[1]*0.45,baseVals[1],u);
   }else if(kModel==='compress'||kModel==='master-comp'){
    v[1]=lerp(1,baseVals[1],Math.max(0.05,u));
    v[5]=lerp(s.controls[5].min,baseVals[5],u);
   }else if(kModel==='tanh'||kModel==='clip'||kModel==='distort'){
    v[0]=lerp(s.controls[0].min,baseVals[0],u);
    v[4]=lerp(s.controls[4].min,baseVals[4],u);
   }else if(kModel==='eq'||kModel==='master-eq'){
    const sc=lerp(0.12,1,u);
    v[0]=baseVals[0]*sc;v[1]=baseVals[1]*sc;v[2]=baseVals[2]*sc;
    v[5]=baseVals[5]*sc;
   }else if(kModel==='ai-eq'){
    v[0]=lerp(0,baseVals[0],u);
    v[4]=baseVals[4]*lerp(0.2,1,u);
   }else if(kModel==='filter'){
    v[1]=lerp(0,baseVals[1],u);
    v[2]=lerp(s.controls[2].min,baseVals[2],u);
    v[3]=lerp(0,baseVals[3],u);
   }else if(kModel==='formant'){
    v[0]=lerp(0,baseVals[0],u);
    v[2]=lerp(20,baseVals[2],u);
    v[3]=baseVals[3]*lerp(0.2,1,u);
   }else if(kModel==='resonator'){
    v[1]=lerp(12,baseVals[1],u);
    v[4]=lerp(0,baseVals[4],u);
   }else if(kModel==='reference'){
    v[1]=lerp(0,baseVals[1],u);
   }else if(kModel==='master-ai'){
    v[2]=lerp(0,baseVals[2],u);
    v[5]=lerp(0,baseVals[5],u);
   }else if(kModel==='linear'){
    v[1]=lerp(s.controls[1].min,baseVals[1],Math.max(0.08,u));
    v[5]=lerp(20,baseVals[5],u);
   }else if(kModel==='legacy'){
    v[0]=lerp(-4,baseVals[0],u);
    v[3]=lerp(0,baseVals[3],u);
    v[4]=lerp(15,baseVals[4],u);
   }
  }
  const sliceImp=impulse*(0.20+0.80*u);
  slices.push({w:lerp(0.68,-0.74,k/4),age:k/4,u,frame:frame(s,v,tSlice,profile,compare,sliceImp)});
 }
 return slices;
}

export {frame,build4DSlices,clamp,lerp,tau,rnd,gauss,soft,normFreq,blue,sigmoid,DSP_NOTES};

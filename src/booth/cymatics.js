// Adapted from JamalDrenthe/Studio-285-Visuals @ 160a5c3.
import {clamp} from './scenes.js';
// Studio 285 Cymatic Resonance Engine (WebGL2 GLSL + Web Audio Analyzer + Presets)
const CYMATIC_NOTE_NAMES=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

const STUDIO_285_CYMATIC_PRESETS=[
 {id:'jd-vocal-cymascope',name:'JD Vocal · CymaScope Water',mode:'2d',shape:'circle',medium:'water',fourDMode:'hypersphere-slice',sharp:62,harm:75,wOff:0},
 {id:'chladni-sub-circle',name:'808 Sub · Circular Sand Plate',mode:'2d',shape:'circle',medium:'sand',fourDMode:'hypersphere-slice',sharp:88,harm:35,wOff:0},
 {id:'chladni-master-square',name:'Master Bus · Chladni Square',mode:'2d',shape:'square',medium:'sand',fourDMode:'hypersphere-slice',sharp:85,harm:65,wOff:0},
 {id:'harmonic-sphere-3d',name:'3D Acoustic Resonance Sphere',mode:'3d',shape:'circle',medium:'plasma',fourDMode:'hypersphere-slice',sharp:72,harm:80,wOff:0},
 {id:'hypersphere-morph-4d',name:'4D Hypersphere · Phase Slice',mode:'4d',shape:'circle',medium:'plasma',fourDMode:'hypersphere-slice',sharp:76,harm:85,wOff:0},
 {id:'spacetime-tunnel-4d',name:'4D Spacetime · Harmonic Tunnel',mode:'4d',shape:'circle',medium:'water',fourDMode:'spacetime-tunnel',sharp:68,harm:78,wOff:0}
];

const CYMATIC_VERTEX_SHADER=`#version 300 es
precision highp float;
out vec2 v_uv;
void main() {
  vec2 pos = vec2(
    float((gl_VertexID & 1) * 2 - 1),
    float(((gl_VertexID >> 1) & 1) * 2 - 1)
  );
  v_uv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const CYMATIC_FRAGMENT_SHADER=`#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;

uniform int u_dimension;  // 0 = 2D, 1 = 3D, 2 = 4D
uniform int u_shape;      // 0 = Circle/Sphere, 1 = Square/Cube
uniform int u_medium;     // 0 = Chladni Sand, 1 = CymaScope Water, 2 = Harmonic Plasma
uniform int u_fourDMode;  // 0 = Hypersphere Slice, 1 = Spacetime Tunnel

uniform vec4 u_modes[4];
uniform vec4 u_bands;
uniform vec4 u_telemetry;
uniform vec3 u_params;
uniform vec2 u_cameraRot;

const float PI = 3.14159265359;

float besselJ(float n, float x) {
  float sum = 0.0;
  const int STEPS = 14;
  float dt = PI / float(STEPS);
  for (int i = 0; i < STEPS; i++) {
    float tau = (float(i) + 0.5) * dt;
    sum += cos(n * tau - x * sin(tau));
  }
  return sum / float(STEPS);
}

float smoothAngularCos(float n, float theta) {
  float n0 = floor(n);
  float n1 = n0 + 1.0;
  return mix(cos(n0 * theta), cos(n1 * theta), fract(n));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float evalField2D(vec2 p, float phaseShift) {
  float totalAmp = 0.001;
  float field = 0.0;
  bool silent = (u_modes[0].w + u_modes[1].w) < 0.015;

  for (int i = 0; i < 4; i++) {
    float weight = (i == 0) ? 1.0 : u_params.y * (1.0 - float(i) * 0.2);
    float amp = silent
      ? (i == 0 ? 0.35 : (i == 1 ? 0.18 : 0.0))
      : u_modes[i].w * weight;
    if (amp < 0.005) continue;

    float n = silent ? (i == 0 ? 4.0 : 7.0) : u_modes[i].x;
    float m = silent ? (i == 0 ? 2.5 : 4.0) : u_modes[i].y;
    float osc = cos(phaseShift * (1.0 + float(i) * 0.35));

    if (u_shape == 0) {
      float r = length(p);
      float theta = atan(p.y, p.x);
      float k = (m * PI + n * 0.65);
      float radial = besselJ(floor(n), k * r);
      float angular = smoothAngularCos(n, theta);
      field += amp * radial * angular * (0.82 + 0.18 * osc);
    } else {
      float termA = cos(n * PI * p.x) * cos(m * PI * p.y);
      float termB = cos(m * PI * p.x) * cos(n * PI * p.y);
      float signMix = sin(u_telemetry.w * PI * 0.5);
      field += amp * (termA - mix(1.0, -1.0, signMix * 0.5 + 0.5) * termB);
    }
    totalAmp += amp;
  }
  return field / totalAmp;
}

float evalField4D(vec3 p, float w, bool use4D) {
  float totalAmp = 0.001;
  float field = 0.0;
  bool silent = (u_modes[0].w + u_modes[1].w) < 0.015;

  for (int i = 0; i < 4; i++) {
    float weight = (i == 0) ? 1.0 : u_params.y * (1.0 - float(i) * 0.22);
    float amp = silent
      ? (i == 0 ? 0.45 : (i == 1 ? 0.22 : 0.0))
      : u_modes[i].w * weight;
    if (amp < 0.005) continue;

    float n = silent ? 3.0 + float(i) * 2.0 : u_modes[i].x * 0.72;
    float m = silent ? 2.0 + float(i) * 1.5 : u_modes[i].y * 0.78;
    float q = silent ? 2.5 + float(i) : u_modes[i].z * 0.75;

    float cx = cos(n * PI * p.x);
    float cy = cos(m * PI * p.y);
    float cz = cos(q * PI * p.z);
    float modeVal = cx * cy + cy * cz + cz * cx;

    if (use4D) {
      float cw = cos((n * 0.6 + m * 0.4) * PI * w);
      float sw = sin((q * 0.7) * PI * w);
      modeVal = modeVal * cw + (sin(n * PI * p.x) * sin(m * PI * p.y) + cz * cw) * sw;
    }

    field += amp * modeVal;
    totalAmp += amp;
  }
  return field / totalAmp;
}

mat3 rotationMatrix(float pitch, float yaw) {
  float cp = cos(pitch), sp = sin(pitch);
  float cy = cos(yaw), sy = sin(yaw);
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cp, -sp, 0.0, sp, cp);
  mat3 ry = mat3(cy, 0.0, sy, 0.0, 1.0, 0.0, -sy, 0.0, cy);
  return ry * rx;
}

vec3 studioPalette(float t, float spectralCenter) {
  vec3 deep = vec3(0.03, 0.06, 0.11);
  vec3 cyan = vec3(0.16, 0.78, 0.96);
  vec3 emerald = vec3(0.18, 0.92, 0.68);
  vec3 amber = vec3(0.98, 0.66, 0.22);
  vec3 mid = mix(cyan, emerald, clamp(spectralCenter, 0.0, 1.0));
  return mix(deep, mix(mid, amber, smoothstep(0.55, 1.0, t)), clamp(t, 0.0, 1.0));
}

vec3 render2DCymatics(vec2 uvCentered) {
  vec2 p = uvCentered / max(0.45, u_params.z * 0.84);
  float mask = (u_shape == 0)
    ? 1.0 - smoothstep(0.995, 1.02, length(p))
    : 1.0 - smoothstep(0.995, 1.02, max(abs(p.x), abs(p.y)));
  float rim = (u_shape == 0)
    ? 1.0 - smoothstep(0.0, 0.018, abs(length(p) - 1.0))
    : 1.0 - smoothstep(0.0, 0.018, abs(max(abs(p.x), abs(p.y)) - 1.0));

  if (mask <= 0.001) {
    return vec3(0.025, 0.038, 0.065) + rim * vec3(0.14, 0.34, 0.48);
  }

  float phase = u_time * (1.8 + u_bands.x * 3.5);
  float f = evalField2D(p, phase);

  float eps = 0.004;
  float fx = evalField2D(p + vec2(eps, 0.0), phase) - f;
  float fy = evalField2D(p + vec2(0.0, eps), phase) - f;
  vec2 grad = vec2(fx, fy) / eps;
  float gradMag = length(grad) + 0.15;

  float nodalDist = abs(f) / (gradMag * 0.38);
  float width = mix(0.24, 0.028, u_params.x);
  float nodalLine = exp(-pow(nodalDist / width, 1.65));

  vec3 col = vec3(0.03, 0.042, 0.068);

  if (u_medium == 0) {
    float grain = hash21(floor(p * u_resolution.y * 0.45) + floor(u_time * 24.0) * step(0.12, abs(f)));
    float sandDensity = nodalLine * (0.72 + 0.45 * grain);
    float scatter = (1.0 - nodalLine) * grain * 0.14 * u_telemetry.x;
    vec3 sandTint = mix(vec3(0.86, 0.89, 0.94), vec3(0.45, 0.88, 0.98), u_telemetry.y * 0.45);
    col += (sandDensity + scatter) * sandTint;
  } else if (u_medium == 1) {
    float rippleHeight = f * (0.35 + u_telemetry.x * 0.85) * sin(u_time * 6.0);
    vec3 normal = normalize(vec3(-grad * (0.32 + u_bands.x * 0.7), 1.0));
    vec3 lightDir1 = normalize(vec3(0.45, 0.6, 0.85));
    vec3 lightDir2 = normalize(vec3(-0.6, -0.35, 0.7));
    float spec1 = pow(max(dot(reflect(-lightDir1, normal), vec3(0.0, 0.0, 1.0)), 0.0), 28.0);
    float spec2 = pow(max(dot(reflect(-lightDir2, normal), vec3(0.0, 0.0, 1.0)), 0.0), 18.0);
    float caustic = smoothstep(0.0, 0.8, abs(rippleHeight) * 2.2) + nodalLine * 0.35;

    col = studioPalette(caustic * 0.75, u_telemetry.y);
    col += spec1 * vec3(0.88, 0.96, 1.0) * 0.85;
    col += spec2 * vec3(0.98, 0.68, 0.28) * (0.25 + u_bands.z * 0.45);
  } else {
    vec3 posCol = vec3(0.14, 0.82, 0.98);
    vec3 negCol = vec3(0.96, 0.46, 0.24);
    float energy = clamp(abs(f) * 1.6, 0.0, 1.0);
    col += mix(negCol, posCol, step(0.0, f)) * energy * (0.35 + u_telemetry.x * 0.65);
    col += nodalLine * vec3(0.92, 0.97, 1.0) * 0.85;
  }

  return col * mask + rim * vec3(0.22, 0.62, 0.85);
}

vec3 renderSpacetimeTunnel4D(vec2 uvCentered) {
  float rScreen = length(uvCentered) / max(0.5, u_params.z * 0.9);
  float angle = atan(uvCentered.y, uvCentered.x) + u_cameraRot.y * 0.4;

  float depth = 1.0 / max(0.06, rScreen);
  float timeSlice = depth * 0.35 - u_time * (0.85 + u_bands.x * 1.4);

  vec2 virtualPlate = vec2(cos(angle), sin(angle)) * fract(timeSlice * 0.5);
  float wave = evalField2D(virtualPlate, timeSlice * 2.4 + u_telemetry.w * PI);

  float ringPulse = abs(sin(timeSlice * PI));
  float nodal = exp(-abs(wave) * mix(4.0, 14.0, u_params.x));
  float fog = smoothstep(0.04, 0.42, rScreen) * smoothstep(1.45, 0.65, rScreen);

  vec3 col = studioPalette(nodal * 0.85 + ringPulse * 0.25, u_telemetry.y);
  col += nodal * ringPulse * vec3(0.9, 0.96, 1.0) * 0.55;
  return col * fog + vec3(0.022, 0.032, 0.055);
}

vec3 renderVolumetric3DAnd4D(vec2 uvCentered, bool is4D) {
  mat3 rot = rotationMatrix(u_cameraRot.x, u_cameraRot.y);
  float camDist = 2.65 / max(0.55, u_params.z);
  vec3 ro = rot * vec3(0.0, 0.0, camDist);
  vec3 rd = rot * normalize(vec3(uvCentered, -1.45));

  float R = 1.05;
  float b = dot(ro, rd);
  float c = dot(ro, ro) - R * R;
  float h = b * b - c;

  vec3 bg = vec3(0.024, 0.035, 0.058) + 0.035 * (1.0 - length(uvCentered));
  if (h < 0.0) return bg;

  float sqrtH = sqrt(h);
  float tNear = max(0.0, -b - sqrtH);
  float tFar = -b + sqrtH;

  const int STEPS = 48;
  float dt = (tFar - tNear) / float(STEPS);
  float t = tNear;

  vec3 accumCol = vec3(0.0);
  float accumAlpha = 0.0;
  float shellSharpness = mix(5.0, 22.0, u_params.x);
  float wSlice = u_telemetry.w + sin(u_time * 0.45) * 0.08;

  for (int i = 0; i < STEPS; i++) {
    vec3 pos = ro + rd * (t + 0.5 * dt);
    bool inside = (u_shape == 0)
      ? (length(pos) <= 1.0)
      : (max(max(abs(pos.x), abs(pos.y)), abs(pos.z)) <= 0.78);

    if (inside) {
      float val = evalField4D(pos, wSlice, is4D);
      float density = exp(-abs(val) * shellSharpness);

      if (density > 0.04) {
        float radialNorm = length(pos);
        vec3 sampleCol;
        if (u_medium == 0) {
          sampleCol = mix(vec3(0.82, 0.87, 0.95), vec3(0.32, 0.86, 0.98), radialNorm);
        } else if (u_medium == 1) {
          sampleCol = studioPalette(1.0 - radialNorm * 0.65, u_telemetry.y);
        } else {
          sampleCol = mix(
            vec3(0.15, 0.82, 0.98),
            vec3(0.98, 0.58, 0.22),
            clamp(radialNorm * 0.85 + val * 0.5, 0.0, 1.0)
          );
        }

        float alpha = density * dt * (1.85 + u_telemetry.x * 2.1);
        accumCol += (1.0 - accumAlpha) * sampleCol * alpha * 1.45;
        accumAlpha += (1.0 - accumAlpha) * alpha;
        if (accumAlpha > 0.96) break;
      }
    }
    t += dt;
  }

  vec3 hitNormal = normalize(ro + rd * tNear);
  float fresnel = pow(1.0 - abs(dot(hitNormal, -rd)), 3.5);
  vec3 rimGlow = fresnel * vec3(0.20, 0.62, 0.86) * 0.45;

  return bg * (1.0 - accumAlpha) + accumCol + rimGlow;
}

void main() {
  vec2 aspectUV = (v_uv - 0.5) * 2.0;
  aspectUV.x *= u_resolution.x / max(1.0, u_resolution.y);

  vec3 color;
  if (u_dimension == 0) {
    color = render2DCymatics(aspectUV);
  } else if (u_dimension == 1) {
    color = renderVolumetric3DAnd4D(aspectUV, false);
  } else {
    if (u_fourDMode == 1) {
      color = renderSpacetimeTunnel4D(aspectUV);
    } else {
      color = renderVolumetric3DAnd4D(aspectUV, true);
    }
  }

  color = color / (1.0 + color * 0.32);
  color = pow(max(color, vec3(0.0)), vec3(0.92));

  fragColor = vec4(color, 1.0);
}`;


export function tap(source){
 const ctx=source.context;
 let leftAnalyser,rightAnalyser,splitter,wAcc=0;
 let freqBuf,rightSpectrum,leftBuf,rightBuf;
 const smoothState={
  rms:0,dbFS:-96,subBass:0,lowMid:0,highMid:0,air:0,spectralCentroid:.3,stereoCoherence:1,wCoordinate:0,
  peaks:[
   {frequencyHz:220,amplitude:0,midiNote:57,noteName:'A3',centsOffset:0,modeN:3.2,modeM:2.4,modeP:2.1},
   {frequencyHz:330,amplitude:0,midiNote:64,noteName:'E4',centsOffset:0,modeN:4.8,modeM:3.1,modeP:2.8},
   {frequencyHz:440,amplitude:0,midiNote:69,noteName:'A4',centsOffset:0,modeN:6.2,modeM:4.0,modeP:3.4},
   {frequencyHz:554,amplitude:0,midiNote:73,noteName:'C#5',centsOffset:0,modeN:7.4,modeM:4.6,modeP:4.1}
  ]
 };
  // Keep the channel spectra independent. Summing to mono would erase an inverted pair.
  splitter=ctx.createChannelSplitter(2);
  leftAnalyser=ctx.createAnalyser();rightAnalyser=ctx.createAnalyser();
  for(const analyser of [leftAnalyser,rightAnalyser]){
    analyser.fftSize=4096;analyser.smoothingTimeConstant=.65;
    analyser.minDecibels=-95;analyser.maxDecibels=-6;
  }
  splitter.connect(leftAnalyser,0);splitter.connect(rightAnalyser,1);
  freqBuf=new Float32Array(leftAnalyser.frequencyBinCount);
  rightSpectrum=new Float32Array(rightAnalyser.frequencyBinCount);
  leftBuf=new Float32Array(leftAnalyser.fftSize);
  rightBuf=new Float32Array(rightAnalyser.fftSize);
  const stereo=ctx.createGain();
  stereo.channelCount=2;stereo.channelCountMode='explicit';stereo.channelInterpretation='speakers';
  source.connect(stereo).connect(splitter);
 function sampleLive(dt,wOffset){
  leftAnalyser.getFloatTimeDomainData(leftBuf);
  rightAnalyser.getFloatTimeDomainData(rightBuf);
  let dot=0,mL=0,mR=0;
  for(let i=0;i<leftBuf.length;i++){const l=leftBuf[i],r=rightBuf[i];dot+=l*r;mL+=l*l;mR+=r*r;}
  const den=Math.sqrt(mL*mR);
  const stereoCorr=den>1e-6?clamp(dot/den,-1,1):0;
  const rawRms=Math.sqrt((mL+mR)/(2*leftBuf.length));
  const dbFS=rawRms>1e-5?Math.max(-96,20*Math.log10(rawRms)):-96;
  leftAnalyser.getFloatFrequencyData(freqBuf);
  rightAnalyser.getFloatFrequencyData(rightSpectrum);
  for(let i=0;i<freqBuf.length;i++)freqBuf[i]=Math.max(freqBuf[i],rightSpectrum[i]);

  const nyq=ctx.sampleRate*.5, bins=freqBuf.length, hzBin=nyq/bins;
  const band=(lo,hi)=>{
   const a=Math.max(1,Math.floor(lo/hzBin)), b=Math.min(bins-1,Math.ceil(hi/hzBin));
   if(b<=a)return 0;
   let acc=0;
   for(let i=a;i<=b;i++){const nm=Math.max(0,(freqBuf[i]+95)/89);acc+=nm*nm;}
   return Math.min(1,Math.sqrt(acc/(b-a+1))*1.45);
  };
  const sub=band(20,90), low=band(90,350), mid=band(350,2500), air=band(2500,16000);

  let wHz=0,tMag=0;
  const minB=Math.max(2,Math.floor(32/hzBin)), maxB=Math.min(bins-3,Math.ceil(4200/hzBin));
  const cands=[];
  for(let i=minB;i<=maxB;i++){
   const db=freqBuf[i], lin=Math.max(0,(db+92)/86);
   wHz+=i*hzBin*lin;tMag+=lin;
   if(lin>.12&&db>freqBuf[i-1]&&db>freqBuf[i+1]){
    const al=freqBuf[i-1],be=db,ga=freqBuf[i+1],dn=al-2*be+ga;
    const p=Number.isFinite(dn)&&Math.abs(dn)>1e-5?.5*((al-ga)/dn):0;
    cands.push({freq:(i+p)*hzBin,amp:Math.min(1,Math.pow(lin,1.25))});
   }
  }
  cands.sort((x,y)=>y.amp-x.amp);
  const picked=[];
  for(const cd of cands){
   if(!picked.some(p=>Math.abs(p.freq-cd.freq)<Math.max(18,p.freq*.08))){
    picked.push(cd);if(picked.length===4)break;
   }
  }
  const rawC=tMag>1e-4?clamp(Math.log2(Math.max(80,wHz/tMag)/80)/7,0,1):smoothState.spectralCentroid;
  const sm=(prev,next)=>prev+(next-prev)*(next>prev?.28:.10);
  const s=smoothState;
  s.rms=sm(s.rms,Math.min(1,rawRms*2.4));
  s.dbFS=dbFS;s.subBass=sm(s.subBass,sub);s.lowMid=sm(s.lowMid,low);s.highMid=sm(s.highMid,mid);s.air=sm(s.air,air);
  s.spectralCentroid=sm(s.spectralCentroid,rawC);
  s.stereoCoherence=stereoCorr;

  for(let i=0;i<4;i++){
   const tg=picked[i], pk=s.peaks[i];
   if(tg){
    const mEx=69+12*Math.log2(tg.freq/440), mRd=Math.round(mEx);
    const oct=Math.floor(mRd/12)-1;
    const pOct=Math.max(0,Math.log2(tg.freq/45));
    pk.frequencyHz=tg.freq;
    pk.amplitude=sm(pk.amplitude,tg.amp);
    pk.midiNote=mRd;pk.noteName=CYMATIC_NOTE_NAMES[((mRd%12)+12)%12]+oct;
    pk.centsOffset=Math.round((mEx-mRd)*100);
    pk.modeN=pk.modeN+(clamp(1.5+pOct*1.45,1,12)-pk.modeN)*.12;
    pk.modeM=pk.modeM+(clamp(1.0+pOct*1.05,1,9)-pk.modeM)*.12;
    pk.modeP=pk.modeP+(clamp(1.0+((pOct*1.3+i)%6),1,8)-pk.modeP)*.12;
   }else{
    pk.amplitude=sm(pk.amplitude,0);pk.noteName="";
   }
  }
  wAcc+=dt*(.35+s.rms*1.4)*.75;
  const autoW=Math.sin(wAcc)*.55+(s.spectralCentroid-.5)*.65+(1-s.stereoCoherence)*.45;
  s.wCoordinate=clamp((wOffset||0)+autoW*.75,-1,1);
  return s;
 }

 return {sampleLive, left:leftBuf, right:rightBuf, close(){
   try{source.disconnect(stereo)}catch{}
   stereo.disconnect();
   splitter.disconnect();
 }};
}
function createCymaticGLRenderer(canvas){
 let gl=null,prog=null,vao=null,u={},lost=false,inited=false,ready=false,softGL=false;
 function compile(type,src){
  const sh=gl.createShader(type);
  if(!sh)return null;
  gl.shaderSource(sh,src);gl.compileShader(sh);
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){gl.deleteShader(sh);return null;}
  return sh;
 }
 function ensureInit(){
  if(inited)return ready&&!lost;
  inited=true;
  if(!canvas)return false;
  gl=canvas.getContext('webgl2',{antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
  if(!gl)return false;
  const dbg=gl.getExtension('WEBGL_debug_renderer_info');
  const ren=String(dbg?gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)||'');
  softGL=/swiftshader|llvmpipe|software|basic render|angle.*swift/i.test(ren);
  const vs=compile(gl.VERTEX_SHADER,CYMATIC_VERTEX_SHADER);
  const fs=compile(gl.FRAGMENT_SHADER,CYMATIC_FRAGMENT_SHADER);
  if(!vs||!fs)return false;
  prog=gl.createProgram();
  gl.attachShader(prog,vs);gl.attachShader(prog,fs);gl.linkProgram(prog);
  gl.deleteShader(vs);gl.deleteShader(fs);
  if(!gl.getProgramParameter(prog,gl.LINK_STATUS)){gl.deleteProgram(prog);prog=null;return false;}
  vao=gl.createVertexArray();
  ['u_resolution','u_time','u_dimension','u_shape','u_medium','u_fourDMode','u_modes[0]','u_modes[1]','u_modes[2]','u_modes[3]','u_bands','u_telemetry','u_params','u_cameraRot'].forEach(n=>{
   u[n]=gl.getUniformLocation(prog,n);
  });
  ready=true;
  return true;
 }
 const events = new AbortController();
 canvas?.addEventListener('webglcontextlost',e=>{e.preventDefault();lost=true;},{signal:events.signal});
 canvas?.addEventListener('webglcontextrestored',()=>{lost=false;inited=false;ready=false;ensureInit();},{signal:events.signal});

 function render(telemetry,opts,state){
  if(!ensureInit()||!gl||!prog||!vao)return false;
  const rect=(canvas.parentElement||canvas).getBoundingClientRect();
  const scale=softGL?Math.min(0.40,280/Math.max(1,rect.width)):Math.min(devicePixelRatio||1,1.5);
  const dw=Math.max(1,Math.floor(rect.width*scale)), dh=Math.max(1,Math.floor(rect.height*scale));
  if(canvas.width!==dw||canvas.height!==dh){canvas.width=dw;canvas.height=dh;}
  gl.viewport(0,0,dw,dh);
  gl.useProgram(prog);
  gl.bindVertexArray(vao);

  const dimIdx=state.mode==='2d'?0:state.mode==='3d'?1:2;
  const shapeIdx=opts.shape==='square'?1:0;
  const medIdx=opts.medium==='sand'?0:opts.medium==='water'?1:2;
  const fdIdx=opts.fourDMode==='spacetime-tunnel'?1:0;

  gl.uniform2f(u['u_resolution'],dw,dh);
  gl.uniform1f(u['u_time'],state.time||0);
  gl.uniform1i(u['u_dimension'],dimIdx);
  gl.uniform1i(u['u_shape'],shapeIdx);
  gl.uniform1i(u['u_medium'],medIdx);
  gl.uniform1i(u['u_fourDMode'],fdIdx);

  for(let i=0;i<4;i++){
   const p=telemetry.peaks[i]||{modeN:3,modeM:2,modeP:2,amplitude:0};
   gl.uniform4f(u[`u_modes[${i}]`],p.modeN,p.modeM,p.modeP,p.amplitude);
  }
  gl.uniform4f(u['u_bands'],telemetry.subBass,telemetry.lowMid,telemetry.highMid,telemetry.air);
  gl.uniform4f(u['u_telemetry'],telemetry.rms,telemetry.spectralCentroid,telemetry.stereoCoherence,telemetry.wCoordinate);
  gl.uniform3f(u['u_params'],telemetry.nodalSharpness??.68,telemetry.harmonicMix??.75,(state.zoom||1)*(telemetry.chamberZoom||1));
  gl.uniform2f(u['u_cameraRot'],state.pitch??.38,-(state.yaw??.31));

  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.bindVertexArray(null);
  return true;
 }

 return {
  dispose(){events.abort();if(gl){if(vao)gl.deleteVertexArray(vao);if(prog)gl.deleteProgram(prog);} ready=false;inited=false;},
  available:()=>ready&&!lost,
  isSoftware:()=>softGL,
  render,
  canvas
 };
}

export {createCymaticGLRenderer,STUDIO_285_CYMATIC_PRESETS};

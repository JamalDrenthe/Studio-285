import {validStacks,type Stack} from './stacks';
export const names = {
  'jd-key': 'JD Key & BPM',
  'jd-clean': 'JD Denoise',
  'jd-space': 'JD Space',
  'jd-echo': 'JD Echo',
  'jd-grid': 'JD TimeGrid',
  'jd-guard': 'JD PeakGuard',
  'jd-formant': 'JD Formant',
  'jd-vocal-transformer': 'JD Vocal Transformer',
  'jd-vocal-rider': 'JD Vocal Rider',
  'jd-doubler': 'JD Doubler',
  'jd-multiband': 'JD Multiband',
  'jd-channel-strip': 'JD Channel Strip',
  'jd-transient': 'JD Transient',
  'jd-dynamic-eq': 'JD Dynamic EQ',
  'jd-gate': 'JD Gate',
  'jd-saturator': 'JD Saturator',
  'jd-eq': 'JD Parametric EQ',
  'jd-compressor': 'JD Compressor',
  'jd-clipper': 'JD Clipper',
  'jd-stereo': 'JD Stereo',
  'jd-tremolo': 'JD Tremolo',
  'jd-autopan': 'JD AutoPan',
  'jd-breath': 'JD Breath Control',
  'jd-declick': 'JD DeClick',
  'jd-deplosive': 'JD DePlosive',
  'jd-vocoder': 'JD Vocoder',
  'jd-vocal-align': 'JD Vocal Align',
  'jd-vocal-exciter': 'JD Vocal Exciter',
  'jd-chorus': 'JD Chorus',
  'jd-flanger': 'JD Flanger',
  'jd-phaser': 'JD Phaser',
  'jd-vibrato': 'JD Vibrato',
  'jd-distortion': 'JD Distortion',
  'jd-crusher': 'JD Bitcrusher',
  'jd-filter': 'JD Filter',
  'jd-ring': 'JD Ring Mod',
  'jd-shift': 'JD Frequency Shifter',
  'jd-granular': 'JD Granular',
  'jd-shimmer': 'JD Shimmer',
  'jd-resonator': 'JD Resonator',
  'jd-lofi': 'JD LoFi',
  'jd-master-eq': 'JD Master EQ',
  'jd-linear-eq': 'JD Linear Phase EQ',
  'jd-master-comp': 'JD Master Compressor',
  'jd-maximizer': 'JD Maximizer',
  'jd-band-width': 'JD Multiband Stereo',
  'jd-harmonics': 'JD Harmonic Exciter',
  'jd-dither': 'JD Dither',
  'jd-auto-master': 'JD Auto Master · RMS',
  'jd-center-split': 'JD Center / Sides',
  'jd-restore': 'JD Audio Restore',
  'jd-dereverb': 'JD DeReverb',
  'jd-declip': 'JD DeClip',
  'jd-balance': 'JD Adaptive EQ',
  'jd-isolate': 'JD Voice Focus · Mid',
  'jd-smart': 'JD Smart Dynamics',
  'jd-legacy': 'JD Legacy Vocal Rack ≈',
} as const;
export type DeviceId = keyof typeof names;
export const deviceIds = Object.keys(names) as DeviceId[];
export const groupById: Record<DeviceId, string> = {
  'jd-key': 'Analyze', 'jd-clean': 'Repair', 'jd-space': 'Space', 'jd-echo': 'Space',
  'jd-breath': 'Vocal',
  'jd-declick': 'Vocal',
  'jd-deplosive': 'Vocal',
  'jd-vocoder': 'Vocal',
  'jd-vocal-align': 'Vocal',
  'jd-vocal-exciter': 'Vocal',
  'jd-chorus': 'Creative',
  'jd-flanger': 'Creative',
  'jd-phaser': 'Creative',
  'jd-vibrato': 'Creative',
  'jd-distortion': 'Creative',
  'jd-crusher': 'Creative',
  'jd-filter': 'Creative',
  'jd-ring': 'Creative',
  'jd-shift': 'Creative',
  'jd-granular': 'Creative',
  'jd-shimmer': 'Creative',
  'jd-resonator': 'Creative',
  'jd-lofi': 'Creative',
  'jd-master-eq': 'Mastering',
  'jd-linear-eq': 'Mastering',
  'jd-master-comp': 'Mastering',
  'jd-maximizer': 'Mastering',
  'jd-band-width': 'Mastering',
  'jd-harmonics': 'Mastering',
  'jd-dither': 'Mastering',
  'jd-auto-master': 'Local DSP',
  'jd-center-split': 'Local DSP',
  'jd-restore': 'Local DSP',
  'jd-dereverb': 'Local DSP',
  'jd-declip': 'Local DSP',
  'jd-balance': 'Local DSP',
  'jd-isolate': 'Local DSP',
  'jd-smart': 'Local DSP',
  'jd-legacy': 'Legacy',
  'jd-formant': 'Vocal', 'jd-vocal-transformer': 'Vocal',
  'jd-vocal-rider': 'Vocal', 'jd-doubler': 'Vocal',
  'jd-multiband': 'Dynamics', 'jd-channel-strip': 'Mixing',
  'jd-transient': 'Dynamics', 'jd-dynamic-eq': 'EQ',
  'jd-gate': 'Dynamics', 'jd-saturator': 'Color',
  'jd-eq': 'EQ', 'jd-compressor': 'Dynamics',
  'jd-grid': 'Creative', 'jd-guard': 'Dynamics', 'jd-clipper': 'Dynamics',
  'jd-stereo': 'Stereo', 'jd-tremolo': 'Modulation', 'jd-autopan': 'Modulation',
};
export const groups = deviceIds.map(id => groupById[id]);
export const patterns = [
  'Normal',
  'Stutter 1/8',
  'Stutter 1/16',
  'Triplet Roll',
  'Tape Stop',
  'Vinyl Start',
  'Reverse',
  'Scratch',
  'Half Speed',
  'Pitch Dive',
  'Glitch Fill',
  'Volume Pump',
];
export type Point = [number, number];
export type Shape = 'linear' | 'smooth' | 'step';
export type Lane = { block?:true; anchor?:{clip:string;offset:number}; points: Point[]; shape: Shape; off?: boolean };
export type Pattern = { name: string; color: string; time: Lane; volume: Lane };
export type Noise = { rate: number; source: string; floor: number; power: number[] };
export type Device = {
  id: DeviceId;
  uid: string;
  v: 1;
  enabled: boolean;
  preset: string;
  params: Record<string, number>;
  sidechain?: string;
  profile?: Noise;
  range?: Point;
  curves?: Pattern[];
  automation?: Record<string, Lane>;
  ir?: string;
};
export type Suite = {
  stacks?:Stack[];
  v: 1;
  master: Device[];
  returns: Device[];
  lockedBpm?: boolean;
  sections?: { tick: number; label: string }[];
};
export const blank = (): Suite => ({ v: 1, master: [], returns: [] });
export type Range = [label: string, initial: number, min: number, max: number, step?: number, options?: string[]];
const options = (title: string, items: string[], index = 0): Range => [
  title,
  index,
  0,
  items.length - 1,
  1,
  items,
];
const mix: Range = ['Mix %', 25, 0, 100],
  out: Range = ['Output dB', 0, -48, 12, 0.1],
  threshold: Range = ['Threshold dB', -28, -80, 0],
  attack: Range = ['Attack ms', 8, 0.1, 250, 0.1],
  release: Range = ['Release ms', 180, 10, 2000],
  low: Range = ['Low cut Hz', 150, 0, 1500],
  high: Range = ['High cut Hz', 7500, 500, 20000],
  depth: Range = ['Ducking dB', 0, 0, 36, 0.5];
const scope = { mix, out, threshold, depth, attack, release };
const wet: Range = ['Mix %', 100, 0, 100];
const voiceFields = {
  formant: ['Formant semitones', 0, -8, 8, 0.1] as Range,
  smoothingHz: ['Smoothing Hz', 300, 150, 750, 10] as Range,
  strength: ['Strength %', 100, 0, 100] as Range,
  out, mix: wet,
};
const modulation = {
  rate: ['Rate Hz', 2, 0.05, 20, 0.05] as Range,
  depth: ['Depth %', 50, 0, 100] as Range,
  mix: wet,
};
export const fields: Record<DeviceId, Record<string, Range>> = {
  'jd-key': {},
  'jd-breath': { threshold: ['Quiet below dB',-24,-65,0], reduction: ['Reduction dB',12,0,36], brightness:['HF share %',50,10,95], mix: wet },
  'jd-declick': { jump:['Spike level',0.25,0.01,1,0.01], mix: wet },
  'jd-deplosive': { cutoff:['Low band Hz',140,60,300], threshold:['Trigger dB',-18,-60,0], reduction:['Reduction dB',14,0,36], mix: wet },
  'jd-vocoder': { carrierHz:['Carrier Hz',110,50,440], mix: wet },
  'jd-vocal-align': { offsetMs:['Offset ms',15,-150,150,0.1], mix: wet },
  'jd-vocal-exciter': { cutoff:['Focus Hz',4000,800,12000], drive:['Drive',3,1,12,0.1], amount:['Blend %',20,0,100], mix: wet },
  'jd-chorus': { rate:['Speed Hz',0.5,0.05,12,0.05], depth:['Depth %',65,0,100], mix: wet },
  'jd-flanger': { rate:['Speed Hz',0.5,0.05,12,0.05], depth:['Depth %',65,0,100], mix: wet },
  'jd-phaser': { rate:['Speed Hz',0.5,0.05,12,0.05], depth:['Depth %',65,0,100], mix: wet },
  'jd-vibrato': { rate:['Speed Hz',5,0.05,12,0.05], depth:['Depth %',65,0,100], mix: wet },
  'jd-distortion': { drive:['Drive',4,1,25,0.1], bias:['Bias',0,-0.5,0.5,0.01], mix: wet },
  'jd-crusher': { bits:['Bits',7,2,16], hold:['Hold samples',4,1,64], mix: wet },
  'jd-filter': { frequency:['Frequency Hz',800,40,12000], highPass:options('Mode',['Low pass','High pass']), mix: wet },
  'jd-ring': { frequency:['Frequency Hz',800,40,12000], mix: wet },
  'jd-shift': { shiftHz:['Shift Hz',100,-2000,2000,1], mix: wet },
  'jd-granular': { grainMs:['Window ms',60,10,160], pitch:['Semitones',7,-12,12,0.1], mix: wet },
  'jd-shimmer': { decay:['Feedback %',55,0,75], amount:['Shine %',35,0,100], mix: wet },
  'jd-resonator': { frequency:['Frequency Hz',800,40,12000], decay:['Feedback %',85,0,95], mix: wet },
  'jd-lofi': { bits:['Bits',8,3,14], hold:['Hold samples',6,1,32], frequency:['Frequency Hz',800,40,12000], mix: wet },
  'jd-master-eq': { lowHz: ['Low Hz', 150, 20, 20000], lowQ: ['Low Q', 1, 0.1, 12, 0.1], lowGain: ['Low gain dB', 1, -18, 18, 0.1],
    midHz: ['Mid Hz', 1000, 20, 20000], midQ: ['Mid Q', 1, 0.1, 12, 0.1], midGain: ['Mid gain dB', 0, -18, 18, 0.1],
    highHz: ['High Hz', 10000, 20, 20000], highQ: ['High Q', 1, 0.1, 12, 0.1], highGain: ['High gain dB', 0, -18, 18, 0.1],
    out, mix: wet },
  'jd-linear-eq': { frequency:['Crossover Hz',2200,800,12000], lowGain:['Bass dB',1,-12,12,0.1], highGain:['Treble dB',0,-12,12,0.1], mix: wet },
  'jd-master-comp': { threshold:['Threshold dB',-20,-60,0], ratio:['Ratio',1.5,1,6,0.1], knee:['Knee dB',6,0,20], attack:['Attack ms',25,1,100], release:['Release ms',180,10,800], out, mix: wet },
  'jd-maximizer': { drive:['Input dB',6,0,24,0.1], ceiling:['Sample ceiling dB',-1,-12,0,0.1], release:['Release ms',90,10,500], mix: wet },
  'jd-band-width': { frequency:['Split Hz',200,60,4000], bass:['Low width %',0,0,200], treble:['High width %',120,0,200], mix: wet },
  'jd-harmonics': { frequency:['Focus Hz',3000,500,13000], drive:['Drive',4,1,15,0.1], amount:['Blend %',20,0,100], mix: wet },
  'jd-dither': { bits:options('Target',['16 bit','20 bit','24 bit']), mix: wet },
  'jd-auto-master': { targetDb:['RMS target dB',-18,-36,-8], limitDb:['Max adjustment dB',6,0,12], ceiling:['Sample ceiling dB',-1,-9,0,0.1], mix: wet },
  'jd-center-split': { component:options('Component',['Center','Sides']), mix: wet },
  'jd-restore': { threshold:['Noise floor dB',-48,-80,-16], amount:['Strength %',60,0,100], mix: wet },
  'jd-dereverb': { amount:['Strength %',60,0,100], holdMs:['Decay ms',220,60,800], mix: wet },
  'jd-declip': { clip:['Plateau amplitude',0.95,0.1,1,0.01], amount:['Strength %',60,0,100], mix: wet },
  'jd-balance': { bass:['Low share %',35,5,85], amount:['Strength %',60,0,100], mix: wet },
  'jd-isolate': { amount:['Strength %',60,0,100], cutoff:['Low cut Hz',120,40,400], mix: wet },
  'jd-smart': { targetDb:['RMS target dB',-18,-36,-8], limitDb:['Max adjustment dB',6,0,12], mix: wet },
  'jd-legacy': { mode:options('Approximation',['SpitClear ≈','Mackie High ≈','Heavy & Wide ≈','Kill the Mic Rumble ≈']), amount:['Strength %',60,0,100], mix: wet },
  'jd-formant': { ...voiceFields },
  'jd-vocal-transformer': { transpose: ['Pitch semitones', 0, -12, 12, 0.1], ...voiceFields },
  'jd-vocal-rider': {
    targetDb: ['Target RMS dBFS', -18, -36, -6, 0.1],
    maxBoost: ['Max boost dB', 6, 0, 18, 0.1],
    maxCut: ['Max cut dB', 9, 0, 24, 0.1],
    floorDb: ['Noise floor dBFS', -54, -90, -38],
    attack: ['Gain down ms', 40, 5, 500],
    release: ['Gain up ms', 300, 20, 2000],
    out, mix: wet,
  },
  'jd-doubler': {
    delayMs: ['Delay ms', 16, 5, 45, 0.1],
    spreadMs: ['Stereo offset ms', 9, 0, 25, 0.1],
    driftMs: ['Drift ms', 1.5, 0, 4, 0.1],
    rate: ['Rate Hz', 0.35, 0.05, 2, 0.05],
    out, mix: ['Mix %', 30, 0, 100],
  },
  'jd-multiband': {
    splitLow: ['Low split Hz', 250, 100, 800],
    splitHigh: ['High split Hz', 3000, 1200, 7500],
    lowThreshold: ['Low threshold dB', -18, -80, 0, 0.1],
    lowRatio: ['Low ratio', 2, 1, 20, 0.1],
    lowGain: ['Low trim dB', 0, -18, 12, 0.1],
    midThreshold: ['Mid threshold dB', -18, -80, 0, 0.1],
    midRatio: ['Mid ratio', 2, 1, 20, 0.1],
    midGain: ['Mid trim dB', 0, -18, 12, 0.1],
    highThreshold: ['High threshold dB', -18, -80, 0, 0.1],
    highRatio: ['High ratio', 2, 1, 20, 0.1],
    highGain: ['High trim dB', 0, -18, 12, 0.1],
    attack, release, out, mix: wet,
  },
  'jd-channel-strip': {
    input: ['Input dB', 0, -24, 24, 0.1],
    lowGain: ['150 Hz gain dB', 0, -18, 18, 0.1],
    midHz: ['Mid Hz', 1600, 100, 10000],
    midQ: ['Mid Q', 1, 0.1, 12, 0.1],
    midGain: ['Mid gain dB', 0, -18, 18, 0.1],
    highGain: ['8 kHz gain dB', 0, -18, 18, 0.1],
    threshold: ['Threshold dB', -18, -80, 0, 0.1],
    ratio: ['Ratio', 2, 1, 20, 0.1],
    knee: ['Knee dB', 6, 0, 24, 0.1],
    attack, release, out, mix: wet,
  },
  'jd-transient': {
    punch: ['Attack dB', 4, -12, 12, 0.1],
    sustain: ['Sustain dB', 0, -12, 12, 0.1],
    windowMs: ['Window ms', 25, 5, 100],
    release, out, mix: wet,
  },
  'jd-dynamic-eq': {
    frequency: ['Center Hz', 3000, 20, 20000],
    q: ['Q', 2, 0.2, 12, 0.1],
    threshold: ['Threshold dB', -24, -80, 0, 0.1],
    ratio: ['Ratio', 3, 1, 20, 0.1],
    rangeDb: ['Range dB', -6, -18, 18, 0.1],
    attack, release, out, mix: wet,
  },
  'jd-gate': {
    threshold: ['Threshold dB', -42, -90, 0, 0.1],
    hysteresis: ['Hysteresis dB', 5, 0, 24, 0.1],
    minimum: ['Maximum reduction dB', 30, 0, 90],
    attack: ['Attack ms', 2, 0.1, 250, 0.1],
    hold: ['Hold ms', 90, 0, 1000],
    release, mix: wet,
  },
  'jd-saturator': {
    drive: ['Drive dB', 6, 0, 30, 0.1],
    out, mix: wet,
  },
  'jd-eq': {
    lowHz: ['Low Hz', 150, 20, 20000], lowQ: ['Low Q', 1, 0.1, 12, 0.1], lowGain: ['Low gain dB', 0, -18, 18, 0.1],
    midHz: ['Mid Hz', 1000, 20, 20000], midQ: ['Mid Q', 1, 0.1, 12, 0.1], midGain: ['Mid gain dB', 0, -18, 18, 0.1],
    highHz: ['High Hz', 8000, 20, 20000], highQ: ['High Q', 1, 0.1, 12, 0.1], highGain: ['High gain dB', 0, -18, 18, 0.1],
    out, mix: wet,
  },
  'jd-compressor': {
    threshold: ['Threshold dB', -18, -80, 0, 0.1], ratio: ['Ratio', 3, 1, 20, 0.1],
    knee: ['Knee dB', 6, 0, 24, 0.1], attack, release, out, mix: wet,
  },
  'jd-clipper': {
    mode: options('Curve', ['Hard', 'Soft']),
    drive: ['Drive dB', 0, 0, 24, 0.1],
    ceiling: ['Ceiling dB', -1, -24, 0, 0.1],
    mix: wet,
  },
  'jd-stereo': { width: ['Width %', 100, 0, 200], mix: wet },
  'jd-tremolo': { ...modulation },
  'jd-autopan': { ...modulation },
  'jd-clean': {
    mode: options('Mode', ['Live Clean', 'Learn Noise', 'Gate']),
    reduction: ['Reduction %', 80, 0, 100],
    floor: ['Noise floor dB', 0, -20, 20, 0.5],
    smooth: ['Smoothing %', 65, 0, 98],
    minimum: ['Maximum reduction dB', 15, 0, 48],
    hum: options('Hum filter', ['Off', '50 Hz', '60 Hz']),
    threshold: ['Threshold dB', -42, -90, 0],
    hysteresis: ['Hysteresis dB', 5, 0, 24],
    hold: ['Hold ms', 90, 0, 1000],
    attack,
    release,
    mix: ['Mix %', 100, 0, 100],
  },
  'jd-space': {
    mode: options('Room', ['Studio Room', 'Warm Plate', 'Vocal Hall', 'Large Hall', 'Ambient', 'Custom IR']),
    pre: ['Predelay ms', 15, 0, 250],
    decay: ['Decay s', 0.6, 0.2, 12, 0.1],
    size: ['Size %', 50, 1, 100],
    diffuse: ['Diffusion %', 84, 1, 100],
    damping: ['Damping %', 55, 0, 100],
    early: ['Early %', 48, 0, 100],
    tail: ['Tail %', 72, 0, 100],
    width: ['Width %', 85, 0, 150],
    low,
    high,
    seed: ['Seed', 285, 1, 65535],
    trim: ['IR start ms', 0, 0, 12000],
    end: ['IR end ms', 12000, 1, 12000],
    normalize: options('Normalize', ['No', 'Yes'], 1),
    ...scope,
  },
  'jd-echo': {
    mode: options('Mode', ['Mono', 'Stereo', 'Ping Pong', 'Slapback', 'Tape', 'Multi Tap'], 2),
    division: options('Sync', ['Free', '1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64'], 3),
    feel: options('Rhythm', ['Straight', 'Dotted', 'Triplet']),
    ms: ['Left ms', 375, 1, 4000, 0.01],
    link: options('Stereo link', ['Free right', 'Linked'], 1),
    right: ['Right ms', 500, 1, 4000, 0.01],
    feedback: ['Feedback %', 32, 0, 96],
    cross: ['Cross feedback %', 0, 0, 96],
    spread: ['Spread %', 100, 0, 100],
    low,
    high,
    mod: ['Modulation ms', 0, 0, 20, 0.1],
    drive: ['Saturation %', 0, 0, 100],
    feed: ['Feed %', 100, 0, 100],
    ...scope,
  },
  'jd-grid': {
    pattern: options('Pattern', patterns),
    length: options('Length', ['Beat', 'Half bar', '1 bar', '2 bars', '4 bars']),
    mix: ['Mix %', 100, 0, 100],
    seed: ['Seed', 285, 1, 65535],
  },
  'jd-guard': {
    detector: options('Detector', ['Sample Peak', 'True Peak']),
    input: ['Input dB', 0, -24, 24, 0.1],
    threshold: ['Threshold dBFS', -4, -36, 0, 0.1],
    ceiling: ['Ceiling dBFS', -1, -12, 0, 0.1],
    attack: ['Attack ms', 1, 0, 10, 0.1],
    release: ['Release ms', 120, 10, 1000],
    ahead: ['Lookahead ms', 5, 0, 20, 0.1],
    link: ['Stereo link %', 100, 0, 100],
  },
};
export const presets: Record<DeviceId, Record<string, Record<string, number>>> = {
  'jd-key': { Analyze: {} },
  'jd-breath': { Default: {}, Gentle:{reduction:6} },
  'jd-declick': { Default: {}, Sensitive:{jump:0.08} },
  'jd-deplosive': { Default: {}, Soft:{reduction:7} },
  'jd-vocoder': { Default: {}, Octave:{carrierHz:220} },
  'jd-vocal-align': { Default: {}, Slap:{offsetMs:65} },
  'jd-vocal-exciter': { Default: {}, Air:{amount:35} },
  'jd-chorus': { Default: {}, Wide:{depth:95,rate:1.2} },
  'jd-flanger': { Default: {}, Fast:{rate:2} },
  'jd-phaser': { Default: {}, Deep:{depth:95} },
  'jd-vibrato': { Default: {}, Gentle:{depth:25} },
  'jd-distortion': { Default: {}, Crunch:{drive:9,bias:0.1} },
  'jd-crusher': { Default: {}, Arcade:{bits:4,hold:9} },
  'jd-filter': { Default: {}, Thin:{highPass:1} },
  'jd-ring': { Default: {}, Metal:{frequency:273} },
  'jd-shift': { Default: {}, Down:{shiftHz:-60} },
  'jd-granular': { Default: {}, Octave:{pitch:-12} },
  'jd-shimmer': { Default: {}, Long:{decay:72} },
  'jd-resonator': { Default: {}, Bell:{frequency:440,decay:93} },
  'jd-lofi': { Default: {}, Tape:{frequency:3400,bits:10,hold:3} },
  'jd-master-eq': { Default: {}, Air:{lowGain:0,highGain:1.5} },
  'jd-linear-eq': { Default: {}, Presence:{lowGain:0,highGain:2} },
  'jd-master-comp': { Default: {}, Glue:{ratio:2,threshold:-16} },
  'jd-maximizer': { Default: {}, Loud:{drive:10} },
  'jd-band-width': { Default: {}, Wide:{treble:150} },
  'jd-harmonics': { Default: {}, Sparkle:{amount:45} },
  'jd-dither': { Default: {}, High:{bits:2} },
  'jd-auto-master': { Default: {}, Soft:{targetDb:-20} },
  'jd-center-split': { Default: {}, Sides:{component:1} },
  'jd-restore': { Default: {}, Gentle:{amount:30} },
  'jd-dereverb': { Default: {}, Room:{holdMs:400} },
  'jd-declip': { Default: {}, Hard:{clip:0.8} },
  'jd-balance': { Default: {}, Lean:{bass:20} },
  'jd-isolate': { Default: {}, Focus:{amount:95} },
  'jd-smart': { Default: {}, Vocal:{targetDb:-14} },
  'jd-legacy': { Default: {}, 'Mackie High ≈':{mode:1,amount:100},'Heavy & Wide ≈':{mode:2,amount:100},'Kill the Mic Rumble ≈':{mode:3,amount:100},'SpitClear ≈':{mode:0,amount:100} },
  'jd-formant': {
    'Warm Resonance': { formant: -2 },
    'Light Resonance': { formant: 2, strength: 75 },
    'Deep Resonance': { formant: -4, smoothingHz: 400 },
  },
  'jd-vocal-transformer': {
    'Low Double': { transpose: -12, formant: -4, mix: 35 },
    'Bright Third': { transpose: 4, formant: 2, mix: 40 },
    'Dark Lead': { transpose: -3, formant: -2 },
  },
  'jd-vocal-rider': {
    'Steady Lead': {},
    'Rap Control': { targetDb: -16, maxBoost: 4, maxCut: 12, attack: 15, release: 160 },
    'Soft Backing': { targetDb: -24, maxBoost: 3, maxCut: 6, attack: 80, release: 500 },
  },
  'jd-doubler': {
    'Natural Double': {},
    'Wide Hook': { delayMs: 21, spreadMs: 16, driftMs: 2.4, rate: 0.25, mix: 42 },
    'Tight Stack': { delayMs: 9, spreadMs: 5, driftMs: 0.6, rate: 0.55, mix: 24 },
  },
  'jd-multiband': {
    'Gentle Balance': {},
    'Bass Control': { splitLow: 180, lowThreshold: -24, lowRatio: 4, midRatio: 1, highRatio: 1 },
    'Soft Top': { splitHigh: 4500, lowRatio: 1, midRatio: 1, highThreshold: -30, highRatio: 4, attack: 2 },
  },
  'jd-channel-strip': {
    'Clean Start': { ratio: 1 },
    'Vocal Focus': { lowGain: -2, midHz: 2800, midGain: 2, highGain: 1, ratio: 3, out: 2 },
    'Drum Bus': { lowGain: 2, midHz: 450, midGain: -2, ratio: 4, attack: 25, release: 100, mix: 70 },
  },
  'jd-transient': {
    'Drum Snap': {},
    'Soft Pick': { punch: -5, sustain: 2, windowMs: 15 },
    'Short Room': { punch: 2, sustain: -6, windowMs: 40, release: 120 },
  },
  'jd-dynamic-eq': {
    'Tame Presence': {},
    'Low Mid Control': { frequency: 280, q: 1.4, threshold: -30, rangeDb: -4, attack: 15 },
    'Air Lift': { frequency: 8500, q: 1, rangeDb: 3, threshold: -36, ratio: 2 },
  },
  'jd-gate': {
    'Vocal Pause': {},
    'Tight Drums': { threshold: -30, hysteresis: 3, attack: 0.2, hold: 25, release: 50, minimum: 60 },
    'Soft Room': { threshold: -50, hysteresis: 8, hold: 160, release: 350, minimum: 12 },
  },
  'jd-saturator': {
    'Warm Touch': { drive: 6, out: -1, mix: 65 },
    'Dense Vocal': { drive: 10, out: -3, mix: 50 },
    'Drum Crunch': { drive: 15, out: -6, mix: 80 },
  },
  'jd-eq': {
    Flat: {},
    'Vocal Clarity': { lowHz: 280, lowGain: -2.5, midHz: 3200, midGain: 2, highHz: 10500, highGain: 1.5 },
    'Warm Body': { lowHz: 180, lowGain: 2, midHz: 3000, midGain: -1.5 },
  },
  'jd-compressor': {
    'Smooth Lead': {},
    'Gentle Bus': { threshold: -12, ratio: 2, knee: 8, attack: 30, release: 250 },
    'Parallel Punch': { threshold: -24, ratio: 6, knee: 0, attack: 12, release: 80, out: 6, mix: 35 },
  },
  'jd-clipper': { 'Peak Trim': {}, 'Soft Drive': { mode: 1, drive: 4, mix: 75 } },
  'jd-stereo': { 'Natural': {}, 'Wide': { width: 130 }, 'Mono': { width: 0 } },
  'jd-tremolo': { 'Pulse': {}, 'Deep Pulse': { rate: 4, depth: 90 } },
  'jd-autopan': { 'Slow Sweep': { rate: 0.5 }, 'Full Sweep': { rate: 1, depth: 100 } },
  'jd-clean': {
    'Bedroom Vocal': {},
    Ventilator: { minimum: 19, reduction: 88, smooth: 72 },
    'Computer Hum': { smooth: 80, minimum: 22 },
    'Spoken Word': { minimum: 18, smooth: 50 },
    'Gentle Rap': { minimum: 10, reduction: 65, smooth: 58 },
  },
  'jd-space': {
    'Close Vocal': { mix: 16 },
    'R&B Plate': { pre: 45, decay: 1.8, mode: 1, low: 230, depth: 5 },
    'Cinematic Hall': { pre: 70, decay: 4, mode: 3, width: 120, mix: 38 },
    'Dream Ad-libs': { pre: 90, decay: 6, mode: 4, depth: 12, high: 4200, mix: 38 },
    'Vocal Hall': { mode: 2, pre: 32, decay: 2.5 },
  },
  'jd-echo': {
    'Ping Pong Hook': {},
    'Old School Slap': { mode: 3, division: 0, ms: 95, feedback: 0, mix: 17 },
    'Vocal Bounce': { mode: 1, division: 4, feel: 1, feedback: 28, low: 260, high: 4800, depth: 6 },
    'Last Word': { division: 4, feel: 1, feedback: 38, mix: 38 },
    'Tape Drift': { mode: 4, high: 3100, mod: 2.5, drive: 28 },
  },
  'jd-grid': Object.fromEntries(
    patterns.map((title, pattern) => [title, { pattern, length: [1, 2, 3, 6, 7, 10].includes(pattern) ? 2 : 0 }]),
  ),
  'jd-guard': {
    'Clean Master': {},
    'True Peak Delivery': { detector: 1 },
    'Vocal Control': { threshold: -8, release: 90, ahead: 3 },
    'Drum Punch': { threshold: -3, attack: 5, ahead: 2, release: 55 },
  },
};
export function device(id: DeviceId, preset = Object.keys(presets[id])[0]): Device {
  const params = Object.fromEntries(Object.entries(fields[id]).map(([k, v]) => [k, v[1]]));
  return {
    id,
    uid: crypto.randomUUID(),
    enabled: true,
    v: 1,
    preset,
    params: { ...params, ...presets[id][preset] },
  };
}
export function isDevice(x: { id: string }): x is Device {
  return Object.hasOwn(names, x.id);
}
const between = (n: number, a: number, b: number) => Number.isFinite(n) && n >= a && n <= b;
const lane = (l: Lane, min: number, max: number, limit: number) =>
  l &&
  (l.anchor===undefined||(l.block===true&&l.anchor&&typeof l.anchor.clip==='string'&&l.anchor.clip.length>0&&l.anchor.clip.length<=256&&Number.isFinite(l.anchor.offset))) &&
  ['smooth', 'linear', 'step'].includes(l.shape) &&
  Array.isArray(l.points) &&
  l.points.length <= 1024 &&
  l.points.every(
    (p, i) =>
      Array.isArray(p) &&
      p.length === 2 &&
      between(p[0], i ? l.points[i - 1][0] + 1e-8 : 0, limit) &&
      between(p[1], min, max),
  );
export function validDevice(s: Device) {
  if (
    !s ||
    typeof s !== 'object' ||
    !isDevice(s) ||
    s.v !== 1 ||
    typeof s.enabled !== 'boolean' ||
    typeof s.uid !== 'string' ||
    !s.uid.length ||
    s.uid.length > 90 ||
    typeof s.preset !== 'string' ||
    s.preset.length > 120 ||
    !s.params ||
    typeof s.params !== 'object'
  )
    return false;
  if (s.sidechain !== undefined && (!['jd-compressor','jd-master-comp'].includes(s.id) ||
      typeof s.sidechain !== 'string' || !s.sidechain.length || s.sidechain.length > 128)) return false;
  const f = fields[s.id];
  if (
    !Object.entries(f).every(
      ([k, r]) => between(s.params[k], r[2], r[3]) && (!r[5] || Number.isInteger(s.params[k])),
    ) ||
    Object.keys(s.params).some((k) => !Object.hasOwn(f, k))
  )
    return false;
  if (
    s.automation &&
    Object.entries(s.automation).some(([k, l]) => !automatable(s.id, k) || !lane(l, f[k][2], f[k][3], 2e7))
  )
    return false;
  if (
    s.range &&
    (!Array.isArray(s.range) ||
      s.range.length !== 2 ||
      !between(s.range[0], 0, 2e7) ||
      !between(s.range[1], s.range[0] + 0.001, 2e7))
  )
    return false;
  if (s.params.detector && s.automation?.ceiling) return false;
  if (
    s.automation?.pattern?.points.some((point) => !Number.isInteger(point[1])) ||
    (s.automation?.pattern && s.automation.pattern.shape !== 'step')
  )
    return false;
  if (
    s.curves &&
    (!Array.isArray(s.curves) ||
      s.curves.length !== 12 ||
      !s.curves.every(
        (p) =>
          p &&
          typeof p.name === 'string' &&
          p.name.length <= 64 &&
          /^#[a-f0-9]{6}$/i.test(p.color) &&
          lane(p.time, 0, 1, 1) &&
          lane(p.volume, 0, 1, 1),
      ))
  )
    return false;
  const h = s.profile;
  return (
    (!s.ir || (typeof s.ir === 'string' && s.ir.length <= 100)) &&
    (!h ||
      (between(h.rate, 8000, 192000) &&
        typeof h.source === 'string' &&
        h.source.length <= 256 &&
        between(h.floor, -160, 30) &&
        Array.isArray(h.power) &&
        h.power.length === 513 &&
        h.power.every((v) => between(v, 0, 1e10))))
  );
}
export const automatable = (id: DeviceId, k: string) =>
  Object.hasOwn(fields[id], k) &&
  (((id === 'jd-formant' || id === 'jd-vocal-transformer') && (k === 'formant' || k === 'strength')) ||
   (id === 'jd-vocal-rider' && k === 'targetDb') ||
   (id === 'jd-multiband' && /^(low|mid|high)(Threshold|Ratio|Gain)$/.test(k)) ||
   (id === 'jd-channel-strip' && ['lowGain', 'midGain', 'highGain', 'ratio'].includes(k)) ||
   (id === 'jd-transient' && (k === 'punch' || k === 'sustain')) ||
   (id === 'jd-dynamic-eq' && (k === 'rangeDb' || k === 'ratio')) ||
   (['jd-master-eq','jd-linear-eq','jd-eq'].includes(id) && ['lowGain', 'midGain', 'highGain'].includes(k)) ||
   (['jd-smart','jd-auto-master'].includes(id) && k==='targetDb') ||
   (['jd-filter','jd-ring','jd-band-width','jd-harmonics'].includes(id) && k==='frequency') ||
   (['jd-master-comp','jd-compressor'].includes(id) && k === 'ratio') ||
   ((id === 'jd-clipper' || id === 'jd-saturator') && k === 'drive') ||
   (id === 'jd-stereo' && k === 'width') ||
   k === 'rate' || [
    'mix',
    'feed',
    'feedback',
    'cross',
    'out',
    'depth',
    'input',
    'ceiling',
    'threshold',
    'pattern',
    'reduction',
    'pan',
    'level',
  ].includes(k));
export function validRack(rows: Device[]) {
  return (
    Array.isArray(rows) &&
    rows.length <= 16 &&
    rows.every(validDevice) &&
    new Set(rows.map((s) => s.uid)).size === rows.length
  );
}
export function validSuite(x: Suite) {
  return (
    x?.v === 1 &&
    (x.lockedBpm === undefined || typeof x.lockedBpm === 'boolean') &&
    (x.stacks===undefined||validStacks(x.stacks)) &&
    validRack(x.master) &&
    validRack(x.returns) &&
    x.returns.length <= 2 &&
    x.returns.every((s) => ['jd-space', 'jd-echo'].includes(s.id)) &&
    x.master.filter((s) => s.id === 'jd-guard').length <= 1 &&
    (!x.sections ||
      (Array.isArray(x.sections) &&
        x.sections.length <= 300 &&
        x.sections.every(
          (s) => s && between(s.tick, 0, 2e7) && typeof s.label === 'string' && s.label.length < 128,
        )))
  );
}
export function valueAt(l: Lane | undefined, t: number, base: number) {
  if (!l || l.off || !l.points.length) return base;
  const p = l.points;
  if (t <= p[0][0]) return p[0][1];
  let a = 0,
    b = p.length;
  while (a + 1 < b) {
    const m = (a + b) >> 1;
    if (p[m][0] <= t) a = m;
    else b = m;
  }
  if (b === p.length || l.shape === 'step') return p[a][1];
  const r = (t - p[a][0]) / (p[b][0] - p[a][0]);
  return p[a][1] + (p[b][1] - p[a][1]) * (l.shape === 'smooth' ? r * r * (3 - 2 * r) : r);
}
export const beatFraction = (p: Record<string, number>) => (4 / 2 ** (p.division - 1)) * [1, 1.5, 2 / 3][p.feel];
export const delayMs = (p: Record<string, number>, bpm: number) =>
  p.division ? (60000 / bpm) * beatFraction(p) : p.ms;
export const active = (d: Device) => d.enabled && d.id !== 'jd-key';
// Four cascaded box filters give approximately half amplitude at the split.
export const splitSize = (rate: number, hz: number) => Math.max(2, Math.round(0.319 * rate / hz));
export function latency(d: Device, rate: number) {
  if (d.id === 'jd-legacy') return active(d) && d.params.mode!==1 ? 512+(d.params.mode===0?800:4096) : 0;
  if (d.id === 'jd-vocal-align') return active(d) ? Math.max(0, Math.round(-d.params.offsetMs * rate / 1000)) : 0;
  if (d.id === 'jd-linear-eq') return active(d) ? 63 : 0;
  if (d.id === 'jd-shift') return active(d) ? 31 : 0;
  if (d.id === 'jd-declip') return active(d) ? 64 : 0;
  if (d.id === 'jd-declick') return active(d) ? 1 : 0;
  if (d.id === 'jd-formant') return active(d) ? 1024 : 0;
  if (d.id === 'jd-vocal-transformer') return active(d) ? 1024 + Math.round(0.02 * rate) : 0;
  if (d.id === 'jd-multiband') return active(d) ? 2 * (splitSize(rate, d.params.splitLow) - 1) : 0;
  if (d.id === 'jd-saturator') return active(d) ? 15 : 0;
  return !active(d)
    ? 0
    : d.id === 'jd-clean' && d.params.mode < 2
      ? 1024
      : d.id === 'jd-guard'
        ? d.params.detector
          ? 96 + Math.max(1, Math.round((d.params.ahead * rate) / 1000))
          : Math.round((d.params.ahead * rate) / 1000)
        : 0;
}
export function rackDelay(rack: Device[], rate: number) {
  return rack.reduce((n, d) => n + latency(d, rate), 0);
}
export function tailTime(rack: Device[], bpm: number, rate = 48000) {
  return Math.min(
    30,
    rack.reduce((t, d) => {
      if (!active(d)) return t;
      const p = d.params;
      // After trimming group delay, unequal band gains can leave one more half kernel.
      if (d.id === 'jd-multiband') return t + 0.638 / p.splitLow;
      if (d.id === 'jd-shimmer') return t + 5;
      if (d.id === 'jd-resonator') return t + 155 / p.frequency;
      if (d.id === 'jd-granular') return t + p.grainMs / 1000;
      if (d.id === 'jd-linear-eq') return t + 63 / rate;
      if (d.id === 'jd-shift') return t + 31 / rate;
      if (['jd-chorus','jd-flanger','jd-vibrato','jd-phaser','jd-lofi','jd-filter','jd-crusher'].includes(d.id)) return t + 0.1;
      if (d.id === 'jd-legacy') return t + (p.mode===1?0.02:(p.mode===0?800:4096)/rate);
      if (d.id === 'jd-vocal-align') return t + (Math.max(0,p.offsetMs) + 1) / 1000;
      if (d.id === 'jd-formant') return t + 1024 / rate;
      if (d.id === 'jd-vocal-transformer') return t + (1024 + Math.round(0.02 * rate)) / rate;
      if (d.id === 'jd-doubler') return t + (p.delayMs + p.spreadMs + p.driftMs + 1) / 1000;
      if (d.id === 'jd-space') return t + p.pre / 1000 + (p.mode === 5 ? 12 : p.decay);
      if (d.id === 'jd-echo')
        return (
          t +
          (Math.max(delayMs(p, bpm), p.link ? 0 : p.right) / 1000) *
            (1 +
              Math.ceil(
                Math.log(0.0005) / Math.log(Math.min(0.96, Math.max(0.0001, (p.feedback + p.cross) / 100))),
              ))
        );
      return t;
    }, 0),
  );
}

import { TempoMap } from './tempoMap';

type Epoch={map:TempoMap;time:number;tick:number;offset:number};
/** Holds the mapping between Web Audio time and score time; never owns a separate BPM. */
export class Transport {
  private epoch:Epoch|null=null;
  private before:Epoch|null=null;
  start(map:TempoMap,time:number,tick=0) {
    this.epoch={map,time,tick,offset:map.ticksToSeconds(tick)};this.before=null;
  }
  stop(){this.epoch=null;this.before=null;}
  get running(){return !!this.epoch;}
  private require(){if(!this.epoch)throw Error('Transport not started');return this.epoch;}
  tempo(){return this.require().map;}
  timeAtTick(tick:number){const e=this.require();return e.time+e.map.ticksToSeconds(tick)-e.offset;}
  tickAt(time:number){
    const e=this.before&&time<this.require().time?this.before:this.require();
    return e.map.secondsToTicks(e.offset+Math.max(0,time-e.time));
  }
  updateMap(map:TempoMap,time:number) {
    const current=this.require();
    const effective=this.before?time:Math.max(time,current.time);
    const tick=this.tickAt(effective);
    this.start(map,effective,tick);
    return tick;
  }
  wrap(time:number,tick:number){
    const previous=this.require();
    this.before=previous;
    this.epoch={map:previous.map,time,tick,offset:previous.map.ticksToSeconds(tick)};
  }
}

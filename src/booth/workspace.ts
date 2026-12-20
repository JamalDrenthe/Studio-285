import {create} from 'zustand';
import {workspaces} from '../i18n/en';

type Mode='vocal'|'production';
export const useWorkspace=create<Record<Mode,number>>(()=>({vocal:0,production:0}));
export function chooseWorkspace(mode:Mode,index:number){
  if(Number.isInteger(index)&&workspaces[index])useWorkspace.setState({[mode]:index});
}
export function dockKey(name:string,index:number){
  // The original unscoped key remains the Production preset for existing users.
  return 'jd.dock.'+name+(index?'.'+workspaces[index]:'');
}

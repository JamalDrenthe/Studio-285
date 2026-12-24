import {createContext,useContext} from 'react';
import {useStore,type StoreApi} from 'zustand';
import {useDawStore} from '../../store/useDawStore';
import {dawAudioEngine} from '../../audio/DawAudioEngine';

export type MixerStore=StoreApi<ReturnType<typeof useDawStore.getState>>;
type Binding={store:MixerStore;engine:typeof dawAudioEngine;vocal:boolean};
const production:Binding={store:useDawStore,engine:dawAudioEngine,vocal:false};
export const MixerBindings=createContext<Binding>(production);
export const useMixerBindings=()=>useContext(MixerBindings);
export function useMixerStore<T>(select:(s:ReturnType<MixerStore['getState']>)=>T):T {
  return useStore(useMixerBindings().store,select);
}

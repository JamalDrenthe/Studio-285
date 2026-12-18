import {useDawStore} from '../../store/useDawStore';

export const defaultMixGoal='Maak een gebalanceerde mix die de bestaande productie respecteert.';
export function openStudioChat(settings=false){
  window.dispatchEvent(new CustomEvent('jd-studio:open-chat',{detail:{settings}}));
}
export function startAiMix(goal=defaultMixGoal,local=false){
  useDawStore.getState().setActiveModal('copilot');
  window.dispatchEvent(new CustomEvent('jd-studio:prepare-mix',{detail:{goal,local}}));
}

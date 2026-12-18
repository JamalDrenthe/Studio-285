import { StudioKnob, type StudioKnobProps } from '../../../components/shared/StudioKnob';

export type KnobProps = Omit<StudioKnobProps, 'accent' | 'automated' | 'onCommitEnd'>;

export function Knob(props: KnobProps) {
  return <StudioKnob {...props} accent="blue" />;
}

// The production export engine is bounded to 4096 sixteenth-note steps.
// A short session keeps its original 90-bar view, while long arrangements
// expand as needed up to the same 256-bar audio/export capacity.
export const MAX_PRODUCTION_BARS = 256;
export const PRODUCTION_END_BAR = MAX_PRODUCTION_BARS + 1;
export const DEFAULT_PLAYLIST_BARS = 90;
export const DEFAULT_SONG_CYCLE_STEPS = 89 * 16;

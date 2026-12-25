// 0.2.21: Compare runs Claude Code sessions on the computer — the tablet has none; its handlers get the same names, the run is refused
export { editionOf } from '../../../desktop/src/main/edition.ts';
export const CLAUDE_CODE_MISSING = 'Compare runs Claude Code on a computer — open it in the desktop app.';
export const findClaude = (): undefined => undefined;
const no = (): never => { throw new Error(CLAUDE_CODE_MISSING); };
export const prepareLanes = no, startCompare = no, laneArgs = no, applyLine = no, newLane = no, promptFor = no, idsInFiles = no;
export const CFM = 'claude-for-manufacturing';
export const installClaudeCode = (): { ok: false; message: string } => ({ ok: false, message: CLAUDE_CODE_MISSING });
export const signInClaudeCode = (): { ok: false; message: string } => ({ ok: false, message: CLAUDE_CODE_MISSING });
export const detectPython = async (): Promise<undefined> => undefined;

// the type of builder-config.mjs for the tests (tsc --noEmit in the QA test stage: TS7016 without it)
export function builderConfig(o: { here: string; linux: boolean; electronVersion: string; defaults?: string }): Record<string, unknown>;

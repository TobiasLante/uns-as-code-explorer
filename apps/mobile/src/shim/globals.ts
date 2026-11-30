// Node globals the shared packages use (Buffer: settings, decoders; process.env: libraries) — injected into the tablet bundle
import { Buffer } from 'buffer';
(globalThis as { Buffer?: unknown }).Buffer ??= Buffer;
(globalThis as { process?: unknown }).process ??= { env: {}, platform: 'android', nextTick: (f: (...a: unknown[]) => void, ...a: unknown[]) => queueMicrotask(() => f(...a)) };
export { Buffer };
// setImmediate: a Node timer some libraries call (seen in the tablet smoke: "setImmediate is not defined")
(globalThis as { setImmediate?: unknown }).setImmediate ??= (f: (...a: unknown[]) => void, ...a: unknown[]) => setTimeout(f, 0, ...a);

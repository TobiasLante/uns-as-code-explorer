import type { Message } from '@uns-explorer/core';
import type { Decoded, Decoder, Value } from '@uns-explorer/decoder-api';

const BOM = '\uFEFF';
const FIRST = new Set(['{', '[', '"', '-', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 't', 'f', 'n']);

function textOf(msg: Message): string | undefined {
  try {
    let t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(msg.payload);
    if (t.startsWith(BOM)) t = t.slice(1);
    return t;
  } catch {
    return undefined;
  }
}

export const jsonDecoder: Decoder = {
  format: 'json',
  canDecode(msg: Message): boolean {
    const t = textOf(msg);
    if (t === undefined) return false;
    let i = 0;
    while (i < t.length && ' \t\r\n'.includes(t.charAt(i))) i++;
    return i < t.length && FIRST.has(t.charAt(i));
  },
  decode(msg: Message): Decoded {
    const t = textOf(msg);
    if (t === undefined) return { ok: false, format: 'json', error: 'not UTF-8' };
    try {
      const value = JSON.parse(t) as Value;
      return { ok: true, format: 'json', value };
    } catch (e) {
      return { ok: false, format: 'json', error: `not JSON: ${(e as Error).message}` };
    }
  },
};

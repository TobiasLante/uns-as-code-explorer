import type { Message } from '@uns-explorer/core';
import type { Decoded, Decoder } from './index.ts';

export function decodeWith(decoders: readonly Decoder[], msg: Message): Decoded | undefined {
  for (const d of decoders) {
    if (d.canDecode(msg)) return d.decode(msg);
  }
  return undefined;
}

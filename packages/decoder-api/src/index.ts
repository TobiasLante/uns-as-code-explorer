// @uns-explorer/decoder-api — The interface every payload decoder implements: canDecode(msg), decode(msg) to a value tree.
import type { Message } from '@uns-explorer/core';

export type Value = null | boolean | number | string | Value[] | { [key: string]: Value };

export type Decoded = { ok: true; format: string; value: Value } | { ok: false; format: string; error: string };

export interface Decoder {
  readonly format: string;
  canDecode(msg: Message): boolean;
  decode(msg: Message): Decoded;
}

export { decodeWith } from './decode-with.ts';

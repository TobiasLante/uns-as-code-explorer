// The contract of the topic detail panel (UX-P15B). Written by the orchestrator; detail.ts implements it.

/** what the panel on the right shows for one topic */
export interface TopicDetail {
  topic: string;
  /** the size of the last payload in bytes */
  bytes: number;
  /** when the last message decoded ok: JSON.stringify(value, null, 2) */
  json?: string;
  /** when it did not: the payload as UTF-8, if that has no U+FFFD and no control character other than tab, LF, CR */
  text?: string;
  /** the first 256 bytes as two lowercase hex digits each, joined by " "; plus " …" when the payload is longer */
  hex: string;
  /** label and value, in the order of the brief: class, messages, rate, last message, quality, change, meta, model */
  facts: [string, string][];
  /** the history (5 minutes): numbers as points when every decoded value is a number, else the value changes as text */
  series: { kind: 'numbers'; points: { t: number; v: number }[] } | { kind: 'changes'; items: { t: number; text: string }[] };
}

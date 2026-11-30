import type { Json, JsonObject, Model } from '@uns-explorer/model-git';
import type { PatternMatch, SubjectPattern } from './types.ts';

function isObj(v: Json | undefined): v is JsonObject {
  return v !== undefined && typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: Json | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function fromSink(sink: JsonObject, file: string, world: 'ot' | 'it', machine: string | undefined): SubjectPattern[] {
  const out: SubjectPattern[] = [];
  for (const [key, separator] of [['subjectPatterns', '.'], ['topicPatterns', '/']] as const) {
    const patterns = sink[key];
    if (!isObj(patterns)) continue;
    for (const delivery of ['telemetry', 'transactional'] as const) {
      const pattern = str(patterns[delivery]);
      if (pattern === undefined) continue;
      const p: SubjectPattern = { pattern, separator, delivery, world, file };
      const streams = sink.streams;
      const stream = isObj(streams) ? str(streams[delivery]) : undefined;
      if (stream !== undefined) p.stream = stream;
      if (machine !== undefined) p.machine = machine;
      const connectionRef = str(sink.connectionRef);
      if (connectionRef !== undefined) p.connectionRef = connectionRef;
      out.push(p);
    }
  }
  return out;
}

export function collectPatterns(model: Model, site: string): SubjectPattern[] {
  const out: SubjectPattern[] = [];
  const s = model.sites.find((x) => x.name === site);
  if (s) {
    const prefix = `sites/${site}/sync/`;
    for (const f of s.files) {
      if (!f.path.startsWith(prefix)) continue;
      const sink = f.json['sink'];
      if (!isObj(sink)) continue;
      out.push(...fromSink(sink, f.path, 'ot', str(f.json['machineId'])));
    }
  }
  const forms: { json: JsonObject; path: string; previous?: SubjectPattern['previous'] }[] = [];
  if (model.convention) forms.push({ json: model.convention.json, path: model.convention.path });
  // UX-G1 (0.2.13): the previous subject form last — a topic matches it only when no current pattern does
  const pc = model.previousConvention;
  if (pc) forms.push({ json: pc.json, path: pc.path, previous: { changedIn: pc.changedIn, until: pc.until, version: pc.version } });
  for (const conv of forms) {
    const worlds = conv.json['worlds'];
    if (isObj(worlds)) {
      for (const w of ['ot', 'it'] as const) {
        const ww = worlds[w];
        if (!isObj(ww)) continue;
        const sink = ww['sink'];
        if (!isObj(sink)) continue;
        const patterns = sink['subjectPatterns'];
        if (!isObj(patterns)) continue;
        for (const delivery of ['telemetry', 'transactional'] as const) {
          const pattern = str(patterns[delivery]);
          if (pattern === undefined) continue;
          const p: SubjectPattern = { pattern, separator: '.', delivery, world: w, file: conv.path, ...(conv.previous ? { previous: conv.previous } : {}) };
          const streams = sink.streams;
          const stream = isObj(streams) ? str(streams[delivery]) : undefined;
          if (stream !== undefined) p.stream = stream;
          const connectionRef = str(sink.connectionRef);
          if (connectionRef !== undefined) p.connectionRef = connectionRef;
          out.push(p);
        }
      }
    }
  }
  return out;
}

export function matchTopic(topic: string, patterns: readonly SubjectPattern[], site?: string): PatternMatch | undefined {
  for (const m of matchesOf(topic, patterns, site)) return m;
  return undefined;
}

/** V1 (core 6.3.0 / UNS convention 4.0.0): every pattern the topic fits, in the patterns' order. {elementId} spans one level or more —
 *  the element path, any depth (owner 16.11.2026: the equipment tree 1:1); the levels after it are read from the END. The resolver takes
 *  the first match whose element path is an instance (an older form can fit the same levels). */
export function* matchesOf(topic: string, patterns: readonly SubjectPattern[], site?: string): Generator<PatternMatch> {
  for (const p of patterns) {
    const levels = topic.split(p.separator);
    let parts = p.pattern.split(p.separator);
    const span = parts.indexOf('{elementId}');
    let tokens: Record<string, string> = {};
    if (span >= 0) {
      const n = levels.length - (parts.length - 1);
      if (n < 1) continue;
      const path = levels.slice(span, span + n);
      if (path.some((x) => x === '')) continue;
      tokens['elementId'] = path.join(p.separator);
      levels.splice(span, n, '\u0000');
      parts = [...parts]; parts[span] = '\u0000';
    } else if (levels.length !== parts.length) continue;
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const level = levels[i];
      if (part === undefined || level === undefined) {
        ok = false;
        break;
      }
      if (part === '\u0000') continue;
      const m = /^\{(\w+)\}$/.exec(part);
      if (m) {
        if (level === '') { ok = false; break; }
        const name = m[1];
        if (name === undefined) { ok = false; break; }
        tokens[name] = level;
      } else if (part !== level) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (p.machine !== undefined && tokens['machine'] !== p.machine) continue;
    if (site !== undefined && tokens['site'] !== undefined && tokens['site'] !== site) continue;
    yield { pattern: p, tokens };
    tokens = {};
  }
}

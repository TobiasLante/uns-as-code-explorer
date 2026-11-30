import type { Model } from '@uns-explorer/model-git';
import type { PropertySource } from './property-types.ts';

const reads = (v: unknown, name: string): boolean => {
  if (Array.isArray(v)) return v.some((x) => reads(x, name));
  if (v === null || typeof v !== 'object') return false;
  return Object.entries(v).some(([k, x]) => (k === 'attr' && x === name) || (k === 'attrs' && Array.isArray(x) && x.includes(name)) || reads(x, name));
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function propertySource(model: Model, profileId: string, name: string, fileText?: string): PropertySource | undefined {
  const profile = model.profiles.find((p) => p.profileId === profileId);
  const property = profile?.properties.find((p) => p.name === name);
  if (!profile || !property) return undefined;
  const rules = profile.constraints
    .filter((c) => reads(c.require, name) || reads(c.when, name))
    .map((c) => ({ name: c.name, json: JSON.stringify(c, null, 2) }));
  let line: number | undefined;
  if (fileText !== undefined) {
    const lines = fileText.split('\n');
    const start = lines.findIndex((l) => l.includes('"properties"'));
    if (start >= 0) {
      const re = new RegExp('"name"\\s*:\\s*"' + escapeRegExp(name) + '"');
      const idx = lines.findIndex((l, i) => i > start && re.test(l));
      if (idx >= 0) line = idx + 1;
    }
  }
  return { profileId, name, path: profile.path, json: JSON.stringify(property, null, 2), rules, ...(line !== undefined ? { line } : {}) };
}

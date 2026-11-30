import type { Constraint, Instance, Json, JsonObject, Model, Profile } from '@uns-explorer/model-git';
import type { RuleBand, RuleView } from './rules-types.ts';

const isObj = (v: Json | undefined): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

export function bandOf(model: Model, site: string, instance: Instance, profile: Profile, constraint: Constraint, article?: string): RuleBand {
  const req = constraint.require;
  if (!isObj(req)) return { origin: 'none' };
  if (req['value'] !== undefined) return { origin: 'profile', band: req['value'] };
  if (req['limits'] !== undefined) return { origin: 'profile', band: req['limits'] };
  const key = req['valueFrom'];
  if (typeof key !== 'string') return { origin: 'none' };
  const s = model.sites.find((x) => x.name === site);
  if (!s) return { origin: 'none', key };
  if (article !== undefined) {
    const r = s.files.find((f) => {
      const match = f.json['match'];
      const values = f.json['values'];
      return f.path.startsWith(`sites/${site}/recipes/`) &&
        f.json['parked'] !== true &&
        f.json['profileRef'] === profile.profileId &&
        isObj(match) &&
        match['article'] === article &&
        isObj(values) &&
        values[key] !== undefined;
    });
    if (r) {
      const values = r.json['values'];
      if (isObj(values)) return { origin: 'recipe', band: values[key], file: r.path, key };
    }
  }
  const st = s.files.find((f) => {
    const values = f.json['values'];
    return f.path.startsWith(`sites/${site}/settings/`) &&
      f.json['instanceRef'] === instance.id &&
      isObj(values) &&
      values[key] !== undefined;
  });
  if (st) {
    const values = st.json['values'];
    if (isObj(values)) return { origin: 'settings', band: values[key], file: st.path, key };
  }
  return { origin: 'none', key };
}

export function rulesFor(model: Model, site: string, instance: Instance, profile: Profile, attr: string, article?: string): RuleView[] {
  return profile.constraints
    .filter((c) => {
      const req = c.require;
      return isObj(req) && req['attr'] === attr;
    })
    .map((c) => {
      const req = c.require;
      const op = isObj(req) && typeof req['op'] === 'string' ? req['op'] : '';
      return {
        constraint: c,
        op,
        band: bandOf(model, site, instance, profile, c, article),
      };
    });
}

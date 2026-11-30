import type { Instance, Json, JsonObject, Model, ReleaseTag } from '@uns-explorer/model-git';
import { instanceAt } from '@uns-explorer/model-git';
import { bandOf } from '@uns-explorer/model-match';
import type { BrokerMessage, DecisionContext, Explanation } from './types.ts';

function isObj(v: Json): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: Json | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export function releaseTagOf(releaseVersion: string, tags: readonly ReleaseTag[]): ReleaseTag | undefined {
  if (releaseVersion === '') return undefined;
  if (releaseVersion.startsWith('unsac/')) return tags.find((t) => t.name === releaseVersion);
  return tags.find((t) => t.version === releaseVersion);
}

// 0.7.2-j J5: an OT envelope's element_id is the element id (codes along partOf, from the model) — before -j it was the instance id.
// Both name one instance of the site: the instance id first (recordings before -j), else the element id of that model. Nothing hardcoded.
export function machineOf(model: Model | undefined, site: string, elementId: string): Instance | undefined {
  if (model === undefined) return undefined;
  return model.sites.find((s) => s.name === site)?.instances.find((i) => i.id === elementId) ?? instanceAt(model, site, elementId);
}

export function explainDecision(msg: BrokerMessage, ctx: DecisionContext): Explanation {
  const p = msg.payload;
  const e: Explanation = {
    ruleId: str(p.ruleId) ?? '',
    value: str(p.value) ?? '',
    at: str(p.timestamp) ?? new Date(msg.receivedAt).toISOString(),
    ruleInCurrent: 'unknown',
    reads: [],
    problems: [],
  };
  const rv = str(p.ruleVersion); if (rv !== undefined) e.ruleVersion = rv;
  const sev = str(p.severity); if (sev !== undefined) e.severity = sev;
  const machine = str(p.element_id); if (machine !== undefined) e.machine = machine;
  const profileId = str(p.definedIn); if (profileId !== undefined) e.profileId = profileId;
  const releaseVersion = str(p.releaseVersion); if (releaseVersion !== undefined) e.releaseVersion = releaseVersion;
  if (p.observed !== undefined) {
    if (typeof p.observed === 'string') {
      try { e.observed = JSON.parse(p.observed) as Json; } catch { e.observed = p.observed; }
    } else e.observed = p.observed;
  }

  if (releaseVersion === undefined) {
    e.problems.push('the decision names no release');
  } else {
    const release = releaseTagOf(releaseVersion, ctx.tags);
    if (release === undefined) {
      e.problems.push(`release ${releaseVersion} is not in the model git`);
    } else {
      e.release = release;
      const m = ctx.modelAtRelease;
      if (m === undefined) {
        e.problems.push(`the model at ${release.name} is not loaded`);
      } else {
        const profile = m.profiles.find((x) => x.profileId === e.profileId);
        const rule = profile?.constraints.find((c) => c.name === e.ruleId);
        if (profile === undefined || rule === undefined) {
          e.problems.push(`rule ${e.ruleId} is not in ${e.profileId ?? ''} at ${release.name}`);
        } else {
          e.rule = rule;
          const reads: string[] = [];
          const req = rule.require;
          if (req !== undefined && isObj(req)) { const a = str(req.attr); if (a !== undefined && !reads.includes(a)) reads.push(a); }
          const when = rule.when;
          if (when !== undefined && isObj(when)) { const a = str(when.attr); if (a !== undefined && !reads.includes(a)) reads.push(a); }
          e.reads = reads;

          const inst = e.machine === undefined ? undefined : machineOf(m, ctx.site, e.machine);
          if (inst !== undefined) e.machine = inst.id;
          if (inst === undefined) {
            e.problems.push(`machine ${e.machine ?? ''} is not an instance at ${release.name}`);
          } else {
            e.band = bandOf(m, ctx.site, inst, profile, rule, ctx.article);
          }

          if (ctx.currentModel !== undefined) {
            const cur = ctx.currentModel.profiles.find((x) => x.profileId === e.profileId)?.constraints.find((c) => c.name === e.ruleId);
            e.ruleInCurrent = cur === undefined ? 'missing' : JSON.stringify(cur) === JSON.stringify(rule) ? 'same' : 'changed';
          }
        }
      }
    }
  }

  const wanted = 'edge-' + (e.machine ?? '');
  let best: BrokerMessage | undefined;
  for (const r of ctx.receipts) {
    if (!r.topic.startsWith('unsac.receipt.')) continue;
    if (str(r.payload.consumerId) !== wanted) continue;
    if (best === undefined || r.receivedAt >= best.receivedAt) best = r;
  }
  if (best !== undefined) {
    const commit = str(best.payload.commit) ?? '';
    e.receipt = { consumerId: wanted, commit, accepted: best.payload.accepted === true, sameRelease: e.release !== undefined && commit === e.release.commit };
  }
  return e;
}

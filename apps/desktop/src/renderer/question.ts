// 0.3.0 views C and E (approved canvas, boards C-map and E-flow): one question walked through the layers. A question is a work record
// specification of the site; its classes light up as an orange path in view D, and the panel tells the path step by step in plain words,
// as the specification states it. The step bar says where a person is: 1 a question · 2 all classes · 3 one class.
import type { ModelMap } from '@uns-explorer/ontology';
import { esc } from './panels.ts';
import { shortName } from './layers.ts';

import type { Question, QuestionStep } from '../main/question-paths.ts';
export type { Question };

const cardsOf = (m: ModelMap) => m.domains.flatMap((d) => d.columns.flatMap((c) => c.cards));
/** the class of a contract node label ("ProductionOrder" → SMProfile-ProductionOrder): the profile named so, else one whose id ends in it */
export function profileOfType(m: ModelMap, type: string): string | undefined {
  const cards = cardsOf(m);
  return cards.find((c) => c.profileId === `SMProfile-${type}`)?.profileId ?? cards.find((c) => c.profileId.endsWith(`-${type}`))?.profileId;
}

/** the classes a question collects: its anchor, every information object type, and the machine (and article) its signal and set-point
 *  views read — in the order a person follows them */
export function questionPathIds(m: ModelMap, q: Question): string[] {
  const types = [q.anchor, ...q.steps.map((s) => s.type), ...(q.views.includes('signals') || q.views.includes('setpoints') ? ['Machine'] : []), ...(q.views.includes('setpoints') ? ['Article'] : [])];
  const out: string[] = [];
  for (const t of types) { const id = profileOfType(m, t); if (id !== undefined && !out.includes(id)) out.push(id); }
  return out;
}

/** the question picker above the bands */
export function questionPickHtml(qs: Question[], picked: string): string {
  return `<label class="q-pick">Question <select id="q-pick"><option value="">— all classes —</option>${qs.map((q) => `<option value="${esc(q.id)}"${q.id === picked ? ' selected' : ''}>${esc(q.title)}</option>`).join('')}</select></label>`;
}

/** where a person is in the flow: a question, all classes, one class */
export function stepBarHtml(question: string, picked: string): string {
  const at = picked !== '' ? 3 : question !== '' ? 1 : 2;
  const step = (n: number, t: string) => `<span class="q-step${n === at ? ' on' : n < at ? ' done' : ''}"><b>${n}</b> ${esc(t)}</span>`;
  return `<div class="q-steps">${step(1, 'a question')}<span class="q-arrow">→</span>${step(2, 'all classes')}<span class="q-arrow">→</span>${step(3, 'one class and its file')}</div>`;
}

/** the path of a question in plain words: what is asked, then each class it collects and how it is reached; each class opens */
export function questionStoryHtml(m: ModelMap, q: Question): string {
  const name = (type: string) => {
    const id = profileOfType(m, type);
    const card = id ? cardsOf(m).find((c) => c.profileId === id) : undefined;
    const label = esc(card ? shortName(card.name) : type);
    return id ? `<a href="#" data-p="${esc(id)}">${label}</a>` : label;
  };
  const how = (s: QuestionStep) => [s.via.length ? `reached through ${s.via.map(name).join(', ')}` : '', s.byValue ? 'found by the value the record names' : ''].filter(Boolean).join(', ');
  const rows = q.steps.filter((s) => s.type !== q.anchor).map((s) => `<li>${name(s.type)}${s.io ? ` <span class="lvl">· ISA-95 ${esc(s.io)}</span>` : ''}${how(s) ? `<div class="lvl">${how(s)}</div>` : ''}</li>`).join('');
  const extra = [q.views.includes('signals') ? 'the machines\' signals in the time the order ran' : '', q.views.includes('setpoints') ? 'the set points of the recipe in force' : '', q.views.includes('window') ? 'every record of the period' : '', q.views.includes('names') ? 'every name the model maps to each element' : ''].filter(Boolean);
  return `<div class="q-story"><div class="lx-kicker">READ THE ORANGE PATH</div><h2>${esc(q.title)}</h2><p class="lvl">${esc(q.description)}</p>`
    + `<ol><li>It starts at the ${name(q.anchor)} <span class="lvl">· the anchor</span></li>${rows}${extra.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`
    + `<p class="lvl">Several systems name the same order, machine and lot differently; the model knows they are one — that is why the path does not break.${q.gaps ? ` The specification also names ${q.gaps} gap${q.gaps === 1 ? '' : 's'} it cannot close yet.` : ''}</p>`
    + `<p class="lvl">Click a class on the path for everything it connects to.</p></div>`;
}

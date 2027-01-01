// The page: renders the view models the main process returns. Every text from the broker is escaped.
import { parseChangelog, whatsNewFor, changeHtml } from './whatsnew.ts';
import { statusText } from './status-line.ts';
import type { ConnectRequest, ExplorerApi, McpTool, OrderRow, DecisionRow } from '../main/api.ts';
import type { PublicConnect } from '../main/settings-types.ts';
import { clearTransportWarning, hostOf, httpsOrigin, sameBroker } from '../main/url-policy.ts';
import { UPDATE_EVERY_MS } from '../main/update.ts';
import type { FollowStep } from '@uns-explorer/views';
import type { Explanation } from '@uns-explorer/decisions';
import type { TopicRow, SemanticRow } from '@uns-explorer/views';
import type { Gap } from '@uns-explorer/gaps';
import { dateTime as fmt, detailHtml, esc, own } from './panels.ts';
import { heroHtml } from './hero.ts';
import { samePick } from './pick.ts';
import { initResize } from './resize.ts';
import type { ModelMap } from '@uns-explorer/ontology';
import { layersHtml, linksInWordsHtml } from './layers.ts';
import { classFileHtml, classTabsHtml, modelStateHtml, propDetails } from './class-view.ts';
import type { ClassTab } from './class-view.ts';
import { questionPathIds, questionPickHtml, questionStoryHtml, stepBarHtml } from './question.ts';
import type { Question } from './question.ts';
import type { LayerView } from './layers.ts';
import { instanceContextHtml } from './instance-context.ts';
import { countsHtml, mapSvg, focusMap, profilePanelHtml, entityHtml, attrMappingSvg, LEGEND, propertyDefHtml, propsOf, sourceHtml } from './model-explorer.ts';
import type { RelatedObject } from './model-explorer.ts';
import { initStage } from './stage.ts';
import { processShellHtml, recipeListHtml, recipeDetailHtml, filterRecipes, useCasesHtml } from './process-views.ts';
import type { RecipeFilter } from './process-views.ts';
import type { RecipeView, WorkRecordView } from '../main/process-views.ts';

declare global { interface Window { explorer: ExplorerApi } }
declare const __APP_VERSION__: string; // build.mjs puts package.json's version here
declare const __APP_LABEL__: string; // 0.2.23-rc1: the version with the release candidate of the build's tag (build.mjs)
declare const __CHANGELOG__: string; // 0.2.0 N1: public/CHANGELOG.md, put here by build.mjs
const api = window.explorer;
initResize(document);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
$('ver').textContent = __APP_LABEL__;
// 0.2.21: the Compare stage (MCP / Claude → Compare)
const stage = initStage(api, $, esc, (on) => showContext(on));
// the page of the newest release (0.2.0 V1 / U1)
const LATEST_PAGE = 'https://github.com/TobiasLante/uns-as-code-explorer/releases/latest';
// 0.2.24: the model of UNS-as-Code over the broker ("uns-as-code:") is named as such — never its version name "current" or a git source
const isBrokerModel = (source: string): boolean => /^uns-as-code:/i.test(source.trim());
const modelName = (source: string, version: string): string => (isBrokerModel(source) ? 'UNS-as-Code' : version);
const expanded = new Set<string>();
let tab = 'connect';
// when a connect started (0: none running); the status bar and the Connect page show the wait
let connectingSince = 0;
let followMode: 'orders' | 'decisions' = 'orders';
let picked = '';
// Topics: the topic in the detail panel; Semantic: plant / profiles / mapping, and what is picked there
let selected = '';
let hexOpen = false;
// Model Explorer: its mode, the zoom of the map, what is picked; the model read once per model in use
type MxMode = 'profiles' | 'entities' | 'mapping' | 'process' | 'usecases';
const MX_MODES: readonly MxMode[] = ['profiles', 'entities', 'mapping', 'process', 'usecases'];
let mxMode: MxMode = 'profiles';
let mxZoom = 1;
// 0.3.0 view D: the classes grouped by the three layers or as the norm sorts them (owner 27.11.2026: both, a toggle)
let lxView: LayerView = 'layers';
// 0.3.0 the class view: its properties with type and ISA-95 path, or its file from the model git
let clsTab: ClassTab = 'class';
// 0.3.0 views C/E: the site's questions and the one walked (its classes as an orange path)
let mxQuestions: Question[] = [], mxQuestion = '';
let mxProfile = '';
let mxEntity = '';
const mxPlantExpanded = new Set<string>();
let mxTopic = '';
let mxJoin = '';
let mxSource = '';
let mxSourceRec = '';
let heroAt = 0;
const relatedCache = new Map<string, RelatedObject[]>();
let mxKey = '';
let mxMap: ModelMap | undefined;
let mxInst: Awaited<ReturnType<ExplorerApi['instances']>> = [];
let mxMapping: Awaited<ReturnType<ExplorerApi['mappings']>> = { sources: [], coverage: [], live: [], props: {} };

function show(t: string): void {
  tab = t;
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) b.classList.toggle('on', b.dataset['tab'] === t);
  for (const v of document.querySelectorAll<HTMLElement>('.view')) v.classList.toggle('on', v.id === `view-${t}`);
  void refresh();
}

function rowHtml(r: TopicRow): string {
  const tw = r.hasChildren ? (r.expanded ? '▾' : '▸') : '';
  const cls = r.cls ? `<span class="badge ${r.cls.kind}${r.cls.certain ? '' : ' probably'}" title="${esc(r.cls.reason)}">${r.cls.kind === 'transactional' ? 'TRANSACT.' : r.cls.kind.toUpperCase()}</span>` : '';
  // the value before the last change beside it; the cell flashes for 2.5 s after a change
  const prev = r.prev !== undefined ? ` <span class="prev">← ${esc(r.prev)}</span>` : '';
  const last = r.notDecodable ? '<span class="bad">◆ not decodable</span>' : `${esc(r.last ?? '')}${prev}`;
  const fresh = r.changedAt !== undefined && Date.now() - r.changedAt < 2500 ? ' flash' : '';
  const topic = r.cls !== undefined && r.kind === 'node';
  const trCls = [r.hasChildren ? 'parent' : '', topic ? 'topic' : '', topic && r.key === selected ? 'sel' : ''].filter(Boolean).join(' ');
  return `<tr class="${trCls}" data-key="${esc(r.key)}"${topic ? ` data-topic="${esc(r.key)}"` : ''}><td class="name d${Math.min(r.depth, 12)}"><span class="tw">${tw}</span>${esc(r.label)}</td>`
    + `<td>${cls}</td><td class="last${fresh}">${last}</td><td class="num">${r.rate > 0 ? `${r.rate}/s · ` : ''}${r.total.toLocaleString('en')}</td></tr>`;
}

function semRowHtml(r: SemanticRow): string {
  const tw = r.hasChildren ? (r.expanded ? '▾' : '▸') : '';
  const sub = r.sub ? ` <span class="lvl">${esc(r.sub)}</span>` : '';
  // the profile opens the profile view; values live in Topics — here only whether the broker delivers it
  // the profile without its "SMProfile-" prefix (the full id in the tooltip): the column stays readable
  const prof = [r.profile ? `<a href="#" data-p="${esc(r.profile)}" title="${esc(r.profile)}">${esc(r.profile.replace(/^SMProfile-/, ''))}</a>` : '', r.level !== undefined ? esc(String(r.level)) : ''].filter(Boolean).join(' · ');
  const del = r.delivery ? `<span class="del ${r.delivery}">${r.delivery}</span>` : '';
  const delivered = r.kind === 'property' || r.kind === 'machine' || r.kind === 'source' ? (r.noData ? '<span class="nodata" title="nothing on the broker">–</span>' : '<span class="ok" title="on the broker">✓</span>') : '';
  return `<tr class="${r.hasChildren ? 'parent' : ''}" data-key="${esc(r.key)}"><td class="name d${Math.min(r.depth, 12)}"><span class="tw">${tw}</span>${del}${esc(r.label)}${sub}</td>`
    + `<td class="lvl">${prof}</td><td>${delivered}</td></tr>`;
}

function gapHtml(g: Gap): string {
  return `<div class="gap ${g.severity}"><h2><span class="sev">${esc(g.severity)}</span>${esc(g.title)}</h2><div class="ev">${g.evidence.map(esc).join(' · ')}</div>`
    + `<ul>${g.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`;
}

function stepHtml(s: FollowStep): string {
  // 0.2.13 UX-F1 (owner 11.11.2026): every link says what it rests on; a match found only by value is shown, marked as such
  const BASIS: Record<string, [string, string]> = {
    edge: ['edge', 'the source declares this edge'],
    relationship: ['relationship', 'a relationship of the profile, carried by this field'],
    target: ['model target', 'the Link names its target in the model (refStatus.target)'],
    value: ['by value', 'the model names no target for this field — the value is the key of these records (found by value, not declared in the model)'],
  };
  const chip = (b: string) => `<span class="bs b-${esc(b)}" title="${esc(own(BASIS, b)?.[1] ?? b)}">${esc(own(BASIS, b)?.[0] ?? b)}</span>`;
  const via = s.via ? `reached from <span class="mono">${esc(s.via.from)}</span> by ${esc(s.via.relation)} (${s.via.direction}, field ${esc(s.via.field)}) ${chip(s.via.basis)}` : 'start';
  // red only for what the model declares and the broker does not hold; a field without a target in the model is grey
  const mark = (l: FollowStep['links'][number]) => (l.found ? '<td class="ok">✓</td>' : l.external !== undefined ? `<td class="nokey" title="a target outside the model: ${esc(l.external)}">↗</td>` : l.value === '' ? '<td class="nokey" title="the record sends no value in this field">·</td>' : l.basis === 'value' ? '<td class="nokey" title="no target in the model, and the value is no key of any record read">·</td>' : '<td class="no">✕</td>');
  const links = s.links.map((l) => `<tr>${mark(l)}<td>${esc(l.relation === 'field' ? '' : l.relation)}${l.reverse ? ' <span class="lvl" title="declared with direction in: the target is the subject">(reverse)</span>' : ''} ${l.direction === 'in' ? '←' : '→'} ${chip(l.basis)}</td>`
    + `<td class="mono">${esc(l.field)} = ${esc(l.value || '—')}</td><td class="lvl">${esc(l.external !== undefined ? `outside the model: ${l.external}` : l.targetIdProp || (l.basis === 'value' ? 'no target in the model' : ''))}</td>`
    + `<td class="mono">${l.problem ? `<span class="prob">${esc(l.problem)}</span>` : esc(l.targets.slice(0, 4).join(', ') + (l.targets.length > 4 ? ` … +${l.targets.length - 4}` : ''))}</td></tr>`).join('');
  // what was sent: every payload field with its value; the fields the links above read are marked
  const linkFields = new Set(s.links.filter((l) => l.direction === 'out').map((l) => l.field));
  const val = (v: unknown) => (v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const sent = Object.entries(s.data).map(([k, v]) => `<div class="${linkFields.has(k) ? 'lf' : ''}">${esc(k)}</div><div class="mono">${esc(val(v))}</div>`).join('');
  return `<div class="step"><h2>${esc(s.label ?? s.sourceId)} <span class="mono">${esc(s.keyValue)}</span>${s.isa95 ? `<span class="isa">${esc(s.isa95)}</span>` : ''}</h2>`
    + `<div class="via">${via} · ${esc(s.sourceId)} · ${fmt(s.receivedAt)}</div><table>${links}</table>`
    + `<details class="sent" open><summary>Sent · ${esc(s.eventType)} · <span class="mono">${esc(s.topic)}</span></summary><div class="kv">${sent}</div></details></div>`;
}
// 0.2.13 UX-F1: a chain can reach hundreds of records (a production order: ~200 BDE confirmations, ~80 material lots) — one line
// says what was reached, and per depth, kind and link the first 5 cards show, the rest behind "+n more"
function followHtml(steps: FollowStep[]): string {
  const SHOW = 5;
  const kinds = new Map<string, number>();
  for (const st of steps.slice(1)) kinds.set(st.label ?? st.sourceId, (kinds.get(st.label ?? st.sourceId) ?? 0) + 1);
  const head = `<div class="chain"><b>${steps.length - 1}</b> records reached${kinds.size ? ' · ' : ''}${[...kinds].map(([k, n]) => `<span class="ck">${n} ${esc(k)}</span>`).join('')}</div>`;
  const groups = new Map<string, FollowStep[]>();
  for (const st of steps) {
    const g = `${st.depth}|${st.sourceId}|${st.via?.from ?? ''}|${st.via?.field ?? ''}|${st.via?.direction ?? ''}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(st);
  }
  return head + [...groups.values()].map((g) => g.slice(0, SHOW).map(stepHtml).join('')
    + (g.length > SHOW ? `<details class="more-steps"><summary>+${g.length - SHOW} more ${esc(g[0]!.label ?? g[0]!.sourceId)}${g[0]!.via ? ` by ${esc(g[0]!.via.field)}` : ''}</summary>${g.slice(SHOW).map(stepHtml).join('')}</details>` : '')).join('');
}
function explainHtml(e: Explanation): string {
  const kv = (k: string, v: string | undefined) => (v ? `<div>${esc(k)}</div><div class="mono">${esc(v)}</div>` : '');
  const band = e.band ? `${e.band.origin}${e.band.file ? ` · ${e.band.file}` : ''}${e.band.band !== undefined ? ` · ${JSON.stringify(e.band.band)}` : ''}` : undefined;
  return `<div class="step"><h2>1 · The decision <span class="isa">BROKER</span></h2><div class="kv">${kv('rule', e.ruleId)}${kv('value', e.value)}${kv('severity', e.severity)}${kv('at', e.at)}${kv('machine', e.machine)}${kv('observed', e.observed !== undefined ? JSON.stringify(e.observed) : undefined)}${kv('release', e.releaseVersion)}</div></div>`
    + `<div class="step"><h2>2 · The rule in that release <span class="isa">GIT</span></h2><div class="kv">${kv('tag', e.release ? `${e.release.name} · ${e.release.commit.slice(0, 7)} · ${e.release.date.slice(0, 10)} · ${e.release.author}` : undefined)}${kv('require', e.rule ? JSON.stringify(e.rule['require']) : undefined)}${kv('when', e.rule && e.rule['when'] ? JSON.stringify(e.rule['when']) : undefined)}${kv('reads', e.reads.join(', '))}${kv('in the model now', e.ruleInCurrent)}</div></div>`
    + `<div class="step"><h2>3 · Where the band came from <span class="isa">GIT</span></h2><div class="kv">${kv('band', band)}</div></div>`
    + `<div class="step"><h2>4 · The release the edge runs <span class="isa">BROKER</span></h2><div class="kv">${kv('receipt', e.receipt ? `${e.receipt.consumerId} · commit ${e.receipt.commit.slice(0, 7)} · ${e.receipt.accepted ? 'accepted' : 'not accepted'} · ${e.receipt.sameRelease ? 'the same release' : 'another release'}` : 'no receipt on the broker')}</div></div>`
    + e.problems.map((p) => `<p class="prob">${esc(p)}</p>`).join('');
}
// an empty list says why: no model, or nothing has arrived since connecting (the Explorer reads from the moment it connects)
async function emptyHint(what: string): Promise<string> {
  const st = await api.status();
  if (!st.connected) return '<li class="hint"><span class="nc">Not connected</span> — connect to a broker on the Connect tab.</li>';
  const why = st.model === undefined ? `Load the model on the Connect tab: without it the Explorer cannot tell which messages are ${what}.`
    : `No ${what} have arrived since you connected; the Explorer shows what the broker sends from then on.`;
  return `<li class="hint">${esc(why)}</li>`;
}
async function refreshFollow(): Promise<void> {
  const article = ($('article') as HTMLInputElement).value.trim();
  if (followMode === 'orders') {
    const rows: OrderRow[] = (await api.orders(article)).slice(0, 200);
    if (rows.length === 0) { $('pick').innerHTML = await emptyHint(article === '' ? 'work orders' : `work orders for an article containing "${article}"`); return; }
    $('pick').innerHTML = rows.map((r) => `<li data-k="${esc(`${r.sourceId}/${r.id}`)}" class="${picked === `${r.sourceId}/${r.id}` ? 'on' : ''}"><div class="t">${esc(r.id)}</div><div class="s">${esc(r.status)} · ${esc(r.article)} · ${esc(r.machine)} · ${fmt(r.at)}</div></li>`).join('');
  } else {
    const rows: DecisionRow[] = (await api.decisions()).slice(0, 200);
    if (rows.length === 0) { $('pick').innerHTML = await emptyHint('rule decisions'); return; }
    $('pick').innerHTML = rows.map((r) => `<li data-k="${esc(r.topic)}" class="${picked === r.topic ? 'on' : ''}"><div class="t">${esc(r.ruleId)}</div><div class="s">${esc(r.value)} · ${esc(r.machine)} · ${fmt(r.at)}</div></li>`).join('');
  }
}
async function showPicked(): Promise<void> {
  if (picked === '') return;
  const same = samePick(() => `${followMode} ${picked}`);
  if (followMode === 'orders') {
    // sourceId never contains '/', the id may
    const cut = picked.indexOf('/');
    // UX-F2 (0.2.14): Follow asks the broker for what it has not loaded — say so when that takes a moment
    const slow = setTimeout(() => { if (same()) $('follow-out').innerHTML = '<p class="hint">Following the links — records not loaded yet are asked from the broker …</p>'; }, 300);
    const steps = await api.follow(picked.slice(0, cut), picked.slice(cut + 1));
    clearTimeout(slow);
    if (!same()) return;
    $('follow-out').innerHTML = steps.length ? followHtml(steps) : '<p class="hint">That record is not on the broker any more.</p>';
  } else {
    const e = await api.explain(picked);
    if (!same()) return;
    $('follow-out').innerHTML = e ? explainHtml(e) : '<p class="hint">No model loaded, or the decision cannot be read.</p>';
  }
}

// the detail panel follows the selected topic; its scroll and the open hex block survive the redraw every second
async function refreshDetail(): Promise<void> {
  const panel = $('detail');
  if (selected === '') { panel.classList.add('hidden'); return; }
  const same = samePick(() => selected);
  const d = await api.topic(selected);
  if (!same()) return;
  if (d === undefined) { selected = ''; panel.classList.add('hidden'); return; }
  const top = panel.scrollTop;
  panel.innerHTML = detailHtml(d);
  const hex = panel.querySelector('details');
  if (hex) { hex.open = hexOpen; hex.addEventListener('toggle', () => { hexOpen = hex.open; }); }
  panel.classList.remove('hidden');
  panel.scrollTop = top;
}


async function refreshModel(key: string, topics: number): Promise<void> {
  $('mx-hint').classList.toggle('hidden', key !== '');
  for (const m of MX_MODES) $(`mx-${m}`).classList.toggle('hidden', key === '' || mxMode !== m);
  if (key === '') { $('mx-counts').innerHTML = ''; return; }
  if (key !== mxKey) {
    mxKey = key;
    mxMap = await api.modelMap();
    mxQuestions = await api.questions();
    if (!mxQuestions.some((x) => x.id === mxQuestion)) mxQuestion = '';
    $('q-box').innerHTML = questionPickHtml(mxQuestions, mxQuestion);
    mxInst = await api.instances();
    mxMapping = await api.mappings();
    relatedCache.clear();
    drawMap();
    $('am-pick').innerHTML = `<option value="all">all sources</option><option value="it" selected>IT sources</option><option value="ot">OT sources</option>`
      + mxMapping.sources.map((m) => `<option value="${esc(m.sourceId)}">${esc(m.sourceId)}</option>`).join('');
    drawAttrMapping();
  }
  if (mxMap) $('mx-counts').innerHTML = countsHtml(mxMap, topics);
  if (mxMode === 'entities') {
    // the plant tree of Semantic, 1:1; the picked instance is marked and its detail stays live
    // instances and IT sources only: the attributes of a machine are in its detail, not in the tree
    // 0.2.9: an instance with a class keeps the instances below it (core600: a work center is an SMProfile-WorkCenter with machines below)
    const parents = new Set(mxInst.map((i) => i.partOf).filter((x): x is string => x !== null));
    const rows = (await api.semantic([...mxPlantExpanded])).filter((r) => r.kind !== 'property')
      .map((r) => (r.kind === 'machine' ? { ...r, hasChildren: parents.has(r.label), expanded: r.expanded && parents.has(r.label) } : r.kind === 'it-header' ? { ...r, label: 'business', sub: 'IT sources' } : r));
    $('mx-plant-rows').innerHTML = rows.map(semRowHtml).join('');
    for (const tr of document.querySelectorAll('#mx-plant-rows tr')) tr.classList.toggle('sel', tr.getAttribute('data-key') === (mxSource !== '' ? `s:${mxSource}` : `i:${mxEntity}`));
    if (mxSource !== '') await showSource(); else if (mxEntity !== '') await showEntity(false);
  }
  if (mxMode === 'mapping') { mxMapping.live = (await api.mappings()).live; drawAttrMapping(); }
  if (mxMode === 'process') await showProcess();
  if (mxMode === 'usecases') await showUseCases();
}

function drawMap(): void {
  if (!mxMap) return;
  const box = $('mx-canvas');
  const top = box.scrollTop, left = box.scrollLeft;
  // 0.3.0 view D: the classes in the three layers (the former map, mapSvg, is no longer drawn here); the picked class and its links lit
  const q = mxQuestions.find((x) => x.id === mxQuestion);
  box.innerHTML = layersHtml(mxMap, mxProfile, lxView, q ? questionPathIds(mxMap, q) : []);
  $('q-steps').innerHTML = stepBarHtml(mxQuestion, mxProfile);
  // nothing picked: the panel tells the question's path, or says what to do
  if (mxProfile === '') $('mx-panel').innerHTML = q ? questionStoryHtml(mxMap, q) : MX_PANEL_HINT;
  const svg = box.querySelector('svg');
  if (svg && box.classList.contains('roomy')) svg.style.margin = `${Math.round(box.clientHeight / 2)}px ${Math.round(box.clientWidth / 2)}px`;
  // a redraw (zoom) keeps the picked profile and its links in front
  for (const c of box.querySelectorAll('.mx-card')) c.classList.toggle('picked', c.getAttribute('data-p') === mxProfile);
  if (svg instanceof SVGSVGElement) focusMap(svg, mxProfile);
  box.scrollTop = top; box.scrollLeft = left;
}
// fit: the whole model into the width of the canvas (never smaller than 0.55, the type stays readable)
function fitMap(): void {
  if (!mxMap) return;
  $('mx-canvas').classList.remove('roomy');
  $('mx-canvas').innerHTML = mapSvg(mxMap, 1);
  const vb = $('mx-canvas').querySelector('svg')?.viewBox.baseVal.width ?? 1;
  setZoom(Math.max(0.3, Math.min(1, ($('mx-canvas').clientWidth - 24) / vb)));
}
// the zoom of the map: the slider and the buttons; the picked profile stays in the middle
function setZoom(z: number, center = true): void {
  mxZoom = Math.min(2, Math.max(0.3, Math.round(z * 100) / 100));
  ($('mx-zoom') as HTMLInputElement).value = String(Math.round(mxZoom * 100));
  $('mx-zoom-v').textContent = `${Math.round(mxZoom * 100)} %`;
  drawMap();
  if (center && mxProfile !== '') centerCard(mxProfile);
}

function drawAttrMapping(): void {
  const pick = ($('am-pick') as HTMLSelectElement).value || 'it';
  const shown = mxMapping.sources.filter((m) => (pick === 'all' ? true : pick === 'it' || pick === 'ot' ? m.world === pick : m.sourceId === pick));
  const names = new Map(Object.entries(mxMapping.props).map(([k, v]) => [k, v.map((x) => x.name)]));
  const box = $('am-out');
  const top = box.scrollTop;
  box.innerHTML = attrMappingSvg(shown, mxMapping.coverage, new Set(mxMapping.live), names, ($('am-search') as HTMLInputElement).value.trim());
  box.scrollTop = top;
}

async function showMxProfile(id: string): Promise<void> {
  mxProfile = id;
  const same = samePick(() => mxProfile);
  const [g, file] = await Promise.all([api.profile(id), api.profileFile(id)]);
  if (!same()) return;
  const roles = new Map(propsOf(mxMapping.props, id).flatMap((p) => (p.role ? [[p.name, p.role] as [string, string]] : [])));
  $('mx-panel').innerHTML = !g ? `<p class="hint">${esc(id)} is not a profile of the model in use.</p>`
    : classTabsHtml(clsTab) + (clsTab === 'file' ? classFileHtml(file)
      : (mxMap ? linksInWordsHtml(mxMap, id) : '') + profilePanelHtml(g, roles, file ? propDetails(file.text) : undefined));
  drawMap();
  for (const c of document.querySelectorAll('#mx-canvas .mx-card')) c.classList.toggle('picked', c.getAttribute('data-p') === id);
  const svg = $('mx-canvas').querySelector<SVGSVGElement>('svg.mx-map');
  if (svg) focusMap(svg, id);
  document.body.classList.add('mx-picked');
  centerCard(id);
}

// 0.2.12: no profile picked — a tap on the empty map, or × on the panel of the large map; every line light again
const MX_PANEL_HINT = $('mx-panel').innerHTML;
function clearMxProfile(): void {
  mxProfile = '';
  $('mx-panel').innerHTML = MX_PANEL_HINT;
  drawMap();
  for (const c of document.querySelectorAll('#mx-canvas .mx-card')) c.classList.remove('picked');
  const svg = $('mx-canvas').querySelector<SVGSVGElement>('svg.mx-map');
  if (svg) focusMap(svg, '');
  document.body.classList.remove('mx-picked');
}

// 0.2.12 (tablet, owner 11.11.2026): the map and the panel reach down to the foot — whatever the head above them takes
function sizeMap(): void {
  const foot = document.querySelector('.foot')?.getBoundingClientRect().height ?? 0;
  for (const id of ['mx-canvas', 'mx-panel', 'am-out']) {
    const el = $(id);
    const top = el.getBoundingClientRect().top;
    if (top > 0) el.style.maxHeight = `${Math.max(240, Math.floor(innerHeight - top - foot - 14))}px`;
  }
}

// auto-centre: the picked profile moves to the middle of the canvas (smoothly); a margin around the map lets a card at the
// edge reach the middle too
function centerCard(id: string): void {
  const box = $('mx-canvas');
  const svg = box.querySelector('svg');
  if (svg && !box.classList.contains('roomy')) {
    box.classList.add('roomy');
    svg.style.margin = `${Math.round(box.clientHeight / 2)}px ${Math.round(box.clientWidth / 2)}px`;
  }
  const card = [...box.querySelectorAll('.mx-card, .lx-chip')].find((c) => c.getAttribute('data-p') === id);
  if (!card) return;
  // view D: the bands scroll only up and down; the picked class comes into view, not to the middle
  if (!svg) { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
  const b = box.getBoundingClientRect(), c = card.getBoundingClientRect();
  // 0.2.12: on the large map the panel lies over its right part — the card goes to the middle of what stays visible
  const over = document.body.classList.contains('mx-big') ? $('mx-panel').getBoundingClientRect().width : 0;
  box.scrollBy({ left: c.left + c.width / 2 - (b.left + (b.width - over) / 2), top: c.top + c.height / 2 - (b.top + b.height / 2), behavior: 'smooth' });
}

// the object types the entity's profile — and its parent profile — is connected to in the contract, with their attributes
async function relatedOf(profileId: string): Promise<RelatedObject[]> {
  const hit = relatedCache.get(profileId);
  if (hit) return hit;
  const g = await api.profile(profileId);
  const parent = g?.neighbors.find((n) => n.kind === 'parent' && n.profileId !== undefined);
  const pg = parent?.profileId ? await api.profile(parent.profileId) : undefined;
  const out: RelatedObject[] = [];
  const add = (gr: typeof g, via?: string) => {
    for (const n of gr?.neighbors ?? []) {
      if ((n.kind !== 'contract-out' && n.kind !== 'contract-in') || n.profileId === undefined || n.profileId === profileId) continue;
      if (out.some((o) => o.profileId === n.profileId && o.relation === n.relation)) continue;
      const card = mxMap?.domains.flatMap((d) => d.columns.flatMap((c) => c.cards.map((x) => ({ x, d: d.domain })))).find((c) => c.x.profileId === n.profileId);
      out.push({ profileId: n.profileId, name: card?.x.name ?? n.label, relation: n.relation, inverse: n.kind === 'contract-in', ...(via ? { via } : {}),
        domain: card?.d ?? 'other', ...(card?.x.objectModel ? { objectModel: card.x.objectModel } : {}), attributes: propsOf(mxMapping.props, n.profileId) });
    }
  };
  add(g); if (pg && parent) add(pg, parent.label);
  relatedCache.set(profileId, out);
  return out;
}

async function showEntity(scroll: boolean): Promise<void> {
  const entity = mxEntity, same = samePick(() => `${mxSource} ${mxEntity}`);
  // 0.3.0: machine limits, recipes and work records from the model files — asked at once, so the view waits no longer than before
  const ctxAsked = api.instanceContext(entity);
  const e = await api.entity(entity);
  if (!same()) return;
  const out = $('mx-entity');
  const top = document.querySelector('main')!.scrollTop;
  if (e && !e.attributes.some((a) => a.topics.includes(mxTopic))) mxTopic = '';
  const message = mxTopic !== '' ? (await api.topic(mxTopic))?.json : undefined;
  const joins = e ? await api.joins(entity) : undefined;
  // the profiles whose records join this instance by value (no contract edge) are related objects too: their own tile, first
  const related = [...(e?.profileId ? await relatedOf(e.profileId) : [])];
  for (const g of joins?.groups ?? []) {
    if (related.some((r) => r.profileId === g.profileId)) continue;
    const card = mxMap?.domains.flatMap((d) => d.columns.flatMap((c) => c.cards.map((x) => ({ x, d: d.domain })))).find((c) => c.x.profileId === g.profileId);
    const field = g.records[0]?.field;
    if (field?.kind !== 'link') continue;
    related.unshift({ profileId: g.profileId, name: card?.x.name ?? g.profileName, relation: field.field, inverse: true, byValue: field.field,
      domain: card?.d ?? 'other', ...(card?.x.objectModel ? { objectModel: card.x.objectModel } : {}), attributes: propsOf(mxMapping.props, g.profileId) });
  }
  const ctx = e ? await ctxAsked : undefined;
  if (!same()) return;
  if (!joins?.groups.some((g) => g.records.some((r) => r.key === mxJoin))) mxJoin = '';
  // the limits, recipes and work records below the existing cards
  out.innerHTML = e ? entityHtml(e, mxTopic, message, related, joins, mxJoin) + instanceContextHtml(ctx) : `<p class="hint">${esc(entity)} is not an instance of the model in use.</p>`;
  // the tree opens down to the picked instance
  if (e && scroll) for (const p of e.path.slice(0, -1)) mxPlantExpanded.add(`i:${p}`);
  if (!scroll) document.querySelector('main')!.scrollTop = top;
}

async function showSource(): Promise<void> {
  const same = samePick(() => mxSource);
  const d = await api.source(mxSource);
  if (!same()) return;
  const top = document.querySelector('main')!.scrollTop;
  if (!d?.records.some((r) => r.key === mxSourceRec)) mxSourceRec = '';
  // 0.7.2-j J5c: the picked record's versions (the main process asks the broker once per record for 30 s)
  const rec = d?.records.find((r) => r.key === mxSourceRec);
  const history = d && rec ? await api.recordHistory(d.sourceId, rec.id) : undefined;
  if (!same()) return;
  $('mx-entity').innerHTML = d ? sourceHtml(d, mxSourceRec, history) : `<p class="hint">${esc(mxSource)} is not a source of the model in use.</p>`;
  document.querySelector('main')!.scrollTop = top;
}

function setMxMode(m: MxMode): void {
  mxMode = m;
  // visible at once, so the map can centre a card before the next refresh
  for (const x of MX_MODES) $(`mx-${x}`).classList.toggle('hidden', mxMode !== x);
  // the head: Map · Resource · Process · Use Cases — Resource holds the instances and the mapping (owner: Mapping stays in the Resource context)
  const resource = m === 'entities' || m === 'mapping';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#mx-mode button')) b.classList.toggle('on', b.dataset['mode'] === m || (resource && b.dataset['group'] === 'resource'));
  $('mx-res').classList.toggle('hidden', !resource);
  for (const b of document.querySelectorAll<HTMLButtonElement>('#mx-res button')) b.classList.toggle('on', b.dataset['mode'] === m);
  void refresh();
}

// 0.3.0 Process context and Use Cases: drawn once per model (the refresh tick leaves them alone, so the filter keeps its focus);
// a pick or a filter change redraws only the list and the detail
let pvKey = '';
let pvRecipes: RecipeView[] = [];
const pvFilter: RecipeFilter = { text: '', cls: '', parked: true };
let pvRecipe = '';
let ucKey = '';
let ucRecords: WorkRecordView[] = [];
let ucPicked = '';

async function showProcess(): Promise<void> {
  const box = $('mx-process');
  if (pvKey === mxKey && box.firstChild) return;
  pvRecipes = await api.recipes();
  pvKey = mxKey;
  if (!pvRecipes.some((r) => r.file === pvRecipe)) pvRecipe = filterRecipes(pvRecipes, pvFilter)[0]?.file ?? '';
  box.innerHTML = processShellHtml(pvRecipes, pvFilter);
  drawRecipes();
}
function drawRecipes(): void {
  const list = document.getElementById('pv-recipes');
  if (!list) return;
  const top = list.scrollTop;
  list.innerHTML = recipeListHtml(pvRecipes, pvFilter, pvRecipe);
  list.scrollTop = top;
  $('pv-recipe').innerHTML = recipeDetailHtml(pvRecipes.find((r) => r.file === pvRecipe));
}
async function showUseCases(): Promise<void> {
  const box = $('mx-usecases');
  if (ucKey === mxKey && box.firstChild) return;
  ucRecords = await api.workRecords();
  ucKey = mxKey;
  if (!ucRecords.some((w) => w.id === ucPicked)) ucPicked = ucRecords[0]?.id ?? '';
  box.innerHTML = useCasesHtml(ucRecords, ucPicked);
}
$('mx-process').addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === 'pv-q') { pvFilter.text = t.value; drawRecipes(); }
});
$('mx-process').addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement & HTMLSelectElement;
  if (t.id === 'pv-cls') pvFilter.cls = t.value;
  else if (t.id === 'pv-parked') pvFilter.parked = t.checked;
  else return;
  drawRecipes();
});
$('mx-process').addEventListener('click', (e) => {
  const tr = (e.target as HTMLElement).closest<HTMLElement>('tr[data-recipe]');
  if (!tr) return;
  pvRecipe = tr.dataset['recipe'] ?? '';
  drawRecipes();
});
$('mx-usecases').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-wr]');
  if (!b) return;
  ucPicked = b.dataset['wr'] ?? '';
  const list = $('mx-usecases').querySelector('.pv-scroll');
  const top = list?.scrollTop ?? 0;
  $('mx-usecases').innerHTML = useCasesHtml(ucRecords, ucPicked);
  const again = $('mx-usecases').querySelector('.pv-scroll');
  if (again) again.scrollTop = top;
});

function scanHtml(sc: { state: 'scanning' | 'done'; streams: number; done: number; stream?: string; read: number }): string {
  const values = `${sc.read.toLocaleString('en')} values`;
  if (sc.state === 'done') return `<span class="what"><b>Scan done</b> · ${values} from ${sc.streams} stream${sc.streams === 1 ? '' : 's'} · live from here on</span>`;
  const head = sc.streams === 0 ? 'looking which streams the broker holds …' : `stream ${Math.min(sc.done + 1, sc.streams)} of ${sc.streams}${sc.stream ? ` · ${esc(sc.stream)}` : ''} · ${values} read`;
  return `<span class="spin"></span><span class="what"><b>Scanning what the broker holds</b> · ${head}`
    + `<progress max="${Math.max(sc.streams, 1)}" value="${sc.done}"></progress><span class="muted">connected — the topics fill in while it scans; live values follow right after it</span></span>`;
}

// 0.2.21: this download has an activation (set once the settings are read)
let hasActivation = false;
async function refresh(): Promise<void> {
  const st = await api.status();
  stage.edition(st.edition);
  stage.connection(`${st.connected ? 'on' : 'off'}|${st.model?.commit ?? ''}|${st.model?.site ?? ''}`);
  $('demo-ended').classList.toggle('hidden', st.demoSession?.ended !== true);
  $('status').classList.toggle('nc', !st.connected && connectingSince === 0);
  $('status').classList.toggle('busy', connectingSince > 0);
  // 0.2.21 (.69, 19.11.2026): which key the demo connection uses — said, never silent
  const dk = st.demoKey;
  const dkText = dk === undefined ? '' : dk.kind === 'activation' ? `2-hour key from the activation${dk.until ? `, until ${new Date(dk.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`
    : dk.kind === 'shipped' ? `the key shipped with this download${dk.until ? ` (until ${dk.until})` : ''}` : `personal key${dk.name ? ` “${dk.name}”` : ''}${dk.until ? ` (until ${dk.until})` : ''}`;
  $('demo-key').textContent = dkText === '' ? '' : `Demo key in use: ${dkText}.`;
  $('demo-key-row').classList.toggle('hidden', dkText === '' && !hasActivation);
  $('use-activation').classList.toggle('hidden', !hasActivation || dk?.kind === 'activation');
  // QA v0.3.0-rc1 (1008 px window): the header cut the line after "wss://nats-dem…" and the key never showed — the key comes first now,
  // the whole line stays in the tooltip
  const keyWord = dkText !== '' ? (dk!.kind === 'activation' ? '2-hour key' : dk!.kind === 'personal' ? `personal key${dk!.name ? ' ' + dk!.name : ''}` : 'shipped key') : '';
  // a short line that fits the bar; the full text in the tooltip
  const status = statusText(st, keyWord, connectingSince);
  // the line in its parts: the bar may break it onto a second line between two parts, never inside one (a cut "model UN…" said nothing)
  const parts = [status.line];
  // 0.2.7 UX-SC1 (owner 29.10.2026: "einloggen -> connected -> scanning", "der Fortschritt muss sichtbar sein")
  const sc = st.connected ? st.scan : undefined;
  if (sc?.state === 'scanning') parts.push(`scanning ${Math.min(sc.done + 1, Math.max(sc.streams, 1))}/${sc.streams || '…'}`);
  $('scan').classList.toggle('hidden', sc === undefined);
  $('scan').classList.toggle('done', sc?.state === 'done');
  if (sc) $('scan').innerHTML = scanHtml(sc);
  const modelPart = st.model ? `model ${modelName(st.model.source ?? '', st.model.tag)} (${st.model.site})` : undefined;
  if (modelPart !== undefined) parts.push(modelPart);
  const segments = parts.flatMap((part) => part.split(' · '));
  $('status').replaceChildren(...segments.flatMap((text, i) => {
    const seg = document.createElement('span');
    seg.className = 'status-part';
    seg.textContent = text;
    return i === 0 ? [seg] : [' · ', seg];
  }));
  $('status').title = modelPart !== undefined ? `${status.title} · ${modelPart}` : status.title;
  // 0.2.0 L1: never silent when the broker connection is gone
  const down = st.connected && st.link !== undefined && st.link.state !== 'open';
  $('status').classList.toggle('down', down);
  if (down) $('status').textContent = `${st.link!.state === 'reconnecting' ? 'reconnecting to' : 'disconnected from'} ${st.url}${st.link!.reason ? ` · ${st.link!.reason}` : ''} · ${st.messages.toLocaleString('en')} msgs so far`;
  // 0.2.0 V1: a model with a newer major than this Explorer reads is never read silently
  const cp = st.model?.compat, older = cp !== undefined && !cp.ok;
  $('compat').classList.toggle('hidden', !older);
  if (older) $('compat').innerHTML = `<b>This Explorer is older than the model.</b> ${cp.lines.map(esc).join(' · ')} · <a href="${LATEST_PAGE}" target="_blank">Get the newest Explorer</a>`;
  // the machine on the Connect page: every 5 s is enough (it walks every instance)
  if (tab === 'connect' && Date.now() - heroAt > 5000) { heroAt = Date.now(); $('hero').innerHTML = heroHtml(await api.hero()); }
  if (tab === 'topics') {
    $('rows').innerHTML = (await api.topics([...expanded], ($('platform') as HTMLInputElement).checked)).map(rowHtml).join('');
    await refreshDetail();
  }
  if (tab === 'model') {
    // 0.2.9 (owner 30.10.2026: "der muss für alle adressen gelten"): the Model Explorer works with every model — a folder, any git URL,
    // any branch or tag; without a broker it shows the git, marked offline
    $('mx-offline').classList.toggle('hidden', !st.model || st.connected);
    // a compact model of the git (the equipment model) is no profile: named here, not a card and not a problem
    const cms = st.model?.models ?? [];
    $('mx-models').classList.toggle('hidden', cms.length === 0);
    // 0.2.12 (tablet): one line, folded; open it for what it is and where it lies
    const excHtml = cms.length === 0 ? '' : `<summary><span class="mx-exc">documented exception</span><b>${esc(cms.map((c) => c.name ?? c.modelId).join(' · '))}</b></summary><div class="more">`
      + cms.map((c) => `<b>${esc(c.name ?? c.modelId)}</b> <span class="lvl">· not a profile, read as a compact model ·</span> <span class="mono small">${esc(c.path)}</span>`).join('<br>') + '</div>';
    if ($('mx-models').getAttribute('data-html') !== excHtml) { $('mx-models').innerHTML = excHtml; $('mx-models').setAttribute('data-html', excHtml); }
    sizeMap();
    $('mx-state').innerHTML = modelStateHtml(st.model);
    await refreshModel(st.model ? `${st.model.tag} ${st.model.commit} ${st.model.site}` : '', st.topics);
  }
  if (tab === 'follow') await refreshFollow();
  if (tab === 'mcp') await refreshMcp();
  if (tab === 'gaps') {
    const gaps = await api.gaps();
    $('gaps-hint').classList.toggle('hidden', gaps.length > 0 || !st.connected || !st.model);
    $('gap-cards').innerHTML = gaps.map(gapHtml).join('');
  }
}

// 0.2.19 (18.11.2026, owner: "der user startet die app … claude verbindet sich automatisch"): the MCP / Claude tab — the server's state,
// on/off and port, how Claude Code connects, one tool tried as Claude calls it, the call log
const PLUGIN_URL = 'http://127.0.0.1:${UNS_EXPLORER_MCP_PORT:-38795}/mcp';
let mcpFormFilled = false;
let mcpToolList: McpTool[] = [];
let mcpPort = 0;
type McpProp = { type?: string; description?: string; anyOf?: { type?: string }[] };
const mcpProps = (t: McpTool | undefined): [string, McpProp][] => Object.entries(((t?.inputSchema ?? {}) as { properties?: Record<string, McpProp> }).properties ?? {});
const mcpRequired = (t: McpTool | undefined): string[] => ((t?.inputSchema ?? {}) as { required?: string[] }).required ?? [];
async function refreshMcp(): Promise<void> {
  const st = await api.mcpStatus();
  $('tab-mcp').classList.toggle('hidden', !st.available);
  if (!mcpFormFilled) { mcpFormFilled = true; ($('mcp-on') as HTMLInputElement).checked = st.enabled; ($('mcp-port') as HTMLInputElement).value = String(st.port); }
  const where = `http://127.0.0.1:${st.port}/mcp`;
  const state = st.running ? `<span class="on">● running</span><span class="mono">${esc(where)}</span>` : `<span class="off">○ ${st.enabled && st.available ? 'not running' : 'off'}</span>`;
  const model = st.model ? `<span>model <b>${esc(modelName(st.model.source, st.model.ref))}</b> @${esc(st.model.commit)} · site ${esc(st.model.site)}${isBrokerModel(st.model.source) ? '' : ` <span class="lvl">${esc(st.model.source)}</span>`}</span>` : '<span class="lvl">no model loaded — Claude gets “no model loaded”: load one on the Connect tab</span>';
  const broker = st.broker ? `<span>broker <span class="mono">${esc(st.broker)}</span></span>` : '<span class="lvl">no broker — the model alone (no records)</span>';
  const html = `${state}${model}${broker}${st.error ? `<span class="err">${esc(st.error)}</span>` : ''}`;
  if ($('mcp-state').innerHTML !== html) $('mcp-state').innerHTML = html;
  if (mcpPort !== st.port) {
    mcpPort = st.port;
    $('mcp-plugin').textContent = `"uns-explorer": { "type": "http", "url": "${PLUGIN_URL}" }`;
    $('mcp-plugin-port').textContent = st.port === 38795 ? '' : `This app listens on port ${st.port}: start Claude Code with UNS_EXPLORER_MCP_PORT=${st.port} set.`;
    $('mcp-add').textContent = `claude mcp add --transport http uns-explorer ${where}`;
  }
  const calls = st.calls.map((c) => `<tr><td class="lvl">${esc(new Date(c.at).toLocaleTimeString())}</td><td><b>${esc(c.tool)}</b></td><td class="mono">${esc(JSON.stringify(c.args))}</td></tr>`).join('')
    || '<tr><td class="lvl">No call yet.</td></tr>';
  if ($('mcp-calls').innerHTML !== calls) $('mcp-calls').innerHTML = calls;
  await refreshCompare(st.model ? `${st.model.ref} ${st.model.commit} ${st.model.site} ${st.broker ?? ''}` : '');
  if (mcpToolList.length === 0 && st.available) {
    mcpToolList = await api.mcpTools();
    $('mcp-tool').innerHTML = mcpToolList.map((t) => `<option value="${esc(t.name)}">${esc(t.name)}${t.title ? ` — ${esc(t.title)}` : ''}</option>`).join('');
    mcpArgsForm();
  }
}
function mcpArgsForm(): void {
  const t = mcpToolList.find((x) => x.name === ($('mcp-tool') as HTMLSelectElement).value);
  const req = mcpRequired(t);
  $('mcp-desc').textContent = t?.description ?? '';
  $('mcp-args').innerHTML = mcpProps(t).map(([k, p]) => `<label>${esc(k)}${req.includes(k) ? ' *' : ' <span class="lvl">(optional)</span>'} <input data-arg="${esc(k)}" autocomplete="off" placeholder="${esc(p.description ?? (p.type ?? (p.anyOf ?? []).map((x) => x.type).join(' | ')))}"></label>`).join('');
}
// the tablet serves no MCP server: no tab there, and no switch
// 0.2.19 (18.11.2026, owner: "an/aus — vom user wählbar"): the header switch "Plant context for Claude" — read at the start, saved on change
function showContext(on: boolean): void {
  ($('claude-context') as HTMLInputElement).checked = on;
  $('claude-context-wrap').classList.toggle('off', !on);
}
void api.mcpStatus().then((st) => {
  $('tab-mcp').classList.toggle('hidden', !st.available);
  $('claude-context-wrap').classList.toggle('hidden', !st.available);
  showContext(st.contextOn);
});
$('claude-context').addEventListener('change', () => {
  const on = ($('claude-context') as HTMLInputElement).checked;
  showContext(on);
  void api.setClaudeContext(on).then((st) => showContext(st.contextOn));
});
// 0.2.19 (18.11.2026, owner: "alles plug&play … für den Vergleich"): the compare card — questions from the loaded data (asked again when
// the model or broker changes, or once a minute while the records fill in), the system exports where the person picks
let compareKey = '';
let compareAt = 0;
async function refreshCompare(key: string): Promise<void> {
  if (key === compareKey && Date.now() - compareAt < 60000) return;
  compareKey = key; compareAt = Date.now();
  const qs = await api.compareQuestions();
  const html = qs.length === 0 ? '<p class="muted small">Load a model and connect to the broker: the questions name an order, a lot and a machine it holds.</p>'
    : qs.map((q) => `<div class="cq"><p id="cq-en-${esc(q.id)}">${esc(q.en)}</p><p class="lvl" id="cq-de-${esc(q.id)}">${esc(q.de)}</p>`
      + `<div class="cq-actions"><button type="button" data-copy="cq-en-${esc(q.id)}">Copy (English)</button><button type="button" data-copy="cq-de-${esc(q.id)}">Kopieren (Deutsch)</button></div>`
      + `<ul>${q.check.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>`).join('');
  if ($('compare-questions').innerHTML !== html) $('compare-questions').innerHTML = html;
  stage.questions(qs);
  // 0.2.20 A1: the card "Ask Claude" — the same questions (English only), each with a copy button and what to look for
  const ask = qs.length === 0 ? '<p class="muted small">Load a model and connect to the broker: the questions name an order, a lot and a machine it holds.</p>'
    : qs.map((q) => `<div class="cq"><p id="aq-en-${esc(q.id)}">${esc(q.en)}</p>`
      + `<div class="cq-actions"><button type="button" data-copy="aq-en-${esc(q.id)}">Copy</button></div>`
      + `<ul>${q.check.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>`).join('');
  if ($('ask-questions').innerHTML !== ask) $('ask-questions').innerHTML = ask;
}
$('compare-questions').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-copy]');
  if (b) copyLine($(b.dataset['copy'] as string), $('compare-copied'), 'paste it into Claude');
});
$('ask-questions').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-copy]');
  if (b) copyLine($(b.dataset['copy'] as string), $('ask-copied'), 'paste it into a new chat');
});
function saveExports(linked: boolean): void {
  const msg = $(linked ? 'compare-exports-linked-msg' : 'compare-exports-msg');
  msg.classList.remove('err'); msg.textContent = '';
  void api.saveExports(linked).then((r) => {
    if ('canceled' in r) return;
    msg.classList.toggle('err', !r.ok);
    msg.textContent = r.ok ? `Saved to ${r.dir}: ${r.files.map((f) => `${f.name} (${f.rows})`).join(', ')}` : r.message;
  }, (e: unknown) => { msg.classList.add('err'); msg.textContent = String((e as Error)?.message ?? e); });
}
$('compare-exports').addEventListener('click', () => saveExports(false));
$('compare-exports-linked').addEventListener('click', () => saveExports(true));
$('mcp-tool').addEventListener('change', mcpArgsForm);
$('mcp-run').addEventListener('click', () => {
  const t = mcpToolList.find((x) => x.name === ($('mcp-tool') as HTMLSelectElement).value);
  if (!t) return;
  const props = Object.fromEntries(mcpProps(t));
  const args: Record<string, unknown> = {};
  for (const i of document.querySelectorAll<HTMLInputElement>('#mcp-args input[data-arg]')) {
    const k = i.dataset['arg']!, v = i.value.trim(), p = props[k];
    if (v === '') continue;
    // a number field (or a time given as a number): sent as a number, anything else as text
    const numeric = p?.type === 'number' || p?.type === 'integer' || ((p?.anyOf ?? []).some((x) => x.type === 'number') && /^-?\d+(\.\d+)?$/.test(v));
    args[k] = numeric && Number.isFinite(Number(v)) ? Number(v) : v;
  }
  const out = $('mcp-out');
  out.classList.remove('hidden', 'err');
  out.textContent = 'calling …';
  void api.mcpTry(t.name, args).then((r) => {
    out.classList.toggle('err', typeof r === 'object' && r !== null && 'error' in r);
    out.textContent = JSON.stringify(r, null, 1);
  });
});
$('mcp-apply').addEventListener('click', () => {
  const port = Number(($('mcp-port') as HTMLInputElement).value.trim());
  const msg = $('mcp-msg');
  msg.textContent = 'restarting …'; msg.className = 'msg';
  void api.setMcp({ enabled: ($('mcp-on') as HTMLInputElement).checked, port }).then((r) => {
    const err = 'error' in r && r.error !== undefined && !('running' in r) ? r.error : undefined;
    msg.className = `msg ${err ? 'err' : 'ok'}`;
    msg.textContent = err ?? ('running' in r && r.running ? `serving on port ${r.port}` : 'running' in r && r.error ? r.error : 'off');
    void refresh();
  });
});
// 0.2.19 rc4: the Claude Desktop extension and the skill, saved where the person picks; the result under the button
for (const [btn, kind] of [['claude-save-ext', 'extension'], ['claude-save-skill', 'skill']] as const) {
  $(btn).addEventListener('click', () => {
    const msg = $(`${btn}-msg`);
    msg.classList.remove('err'); msg.textContent = '';
    void api.saveClaudeAsset(kind).then((r) => {
      if ('canceled' in r) return;
      msg.classList.toggle('err', !r.ok);
      msg.textContent = r.ok ? `Saved: ${r.path}` : r.message;
    }, (e: unknown) => { msg.classList.add('err'); msg.textContent = String((e as Error)?.message ?? e); });
  });
}
function copyLine(code: HTMLElement, msg: HTMLElement, hint: string): void {
  const text = code.textContent ?? '';
  const done = (ok: boolean) => { msg.textContent = ok ? `Copied — ${hint}.` : 'Select the line and copy it.'; };
  // the page has no clipboard permission: the selection is copied as a person would
  const r = document.createRange(); r.selectNodeContents(code);
  const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  if (ok || !navigator.clipboard) done(ok);
  else void navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
}
$('mcp-copy').addEventListener('click', () => copyLine($('mcp-add'), $('mcp-copied'), 'paste it into a terminal'));
// 0.2.19 rc4: the two Claude for Manufacturing lines go into Claude Code
$('cfm').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-copy]');
  if (b) copyLine($(b.dataset['copy'] as string), $('cfm-copied'), 'paste it into Claude Code');
});

$('tabs').addEventListener('click', (e) => { const t = (e.target as HTMLElement).dataset['tab']; if (t) show(t); });
// the Connect page names the model files it could not use; the link opens Gaps
$('hero').addEventListener('click', (e) => { const a = (e.target as HTMLElement).closest<HTMLElement>('[data-go]'); if (a) { e.preventDefault(); show(a.dataset['go'] as Parameters<typeof show>[0]); } });   // 0.2.0 D2: every step's link
$('rows').addEventListener('click', (e) => {
  const tr = (e.target as HTMLElement).closest('tr');
  const key = tr?.dataset['key'];
  if (tr === null || key === undefined) return;
  // a topic opens (or closes) its panel; a node with children folds out
  const t = tr.dataset['topic'];
  if (t !== undefined) selected = selected === t ? '' : t;
  if (tr.classList.contains('parent')) { if (expanded.has(key)) expanded.delete(key); else expanded.add(key); }
  void refresh();
});
$('detail').addEventListener('click', (e) => {
  if ((e.target as HTMLElement).id === 'detail-close') { selected = ''; void refresh(); }
});

// Model Explorer
$('mx-legend').innerHTML = LEGEND.map(([c, t]) => `<span class="lg"><svg width="22" height="8"><line x1="0" y1="4" x2="22" y2="4" class="mx-link ${c}"/></svg>${esc(t)}</span>`).join('');
$('mx-mode').addEventListener('click', (e) => { const m = (e.target as HTMLElement).dataset['mode']; if ((MX_MODES as readonly string[]).includes(m ?? '')) setMxMode(m as MxMode); });
$('mx-res').addEventListener('click', (e) => { const m = (e.target as HTMLElement).dataset['mode']; if ((MX_MODES as readonly string[]).includes(m ?? '')) setMxMode(m as MxMode); });
$('mx-tools').addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  const d = t.dataset['dom'];
  if (d) $('mx-canvas').classList.toggle(`hide-${d}`, !t.checked);
  if (t.id === 'mx-alllinks') $('mx-canvas').classList.toggle('quiet', !t.checked);
});
$('q-box').addEventListener('change', (e) => {
  const sel = e.target as HTMLSelectElement;
  if (sel.id !== 'q-pick') return;
  mxQuestion = sel.value;
  if (mxProfile !== '') clearMxProfile(); else drawMap();
});
$('lx-view').addEventListener('click', (e) => {
  const v = (e.target as HTMLElement).closest('button')?.dataset['lx'];
  if (v !== 'layers' && v !== 'norm') return;
  lxView = v;
  for (const b of document.querySelectorAll<HTMLButtonElement>('#lx-view button')) b.classList.toggle('on', b.dataset['lx'] === v);
  drawMap();
  if (mxProfile !== '') centerCard(mxProfile);
});
$('mx-tools').addEventListener('click', (e) => {
  const z = (e.target as HTMLElement).dataset['z'];
  if (z === undefined) return;
  if (z === '0') { fitMap(); return; }
  setZoom(mxZoom + Number(z) * 0.1);
});
// hover a card: its links and the cards at their other end light up, the rest fades — 0.2.13: only for a real mouse. A finger has no
// hover: after a tap the browser sends a compat "mouseover" to whatever lies under the finger once the page changed (the × closed the
// panel, a card lay under it, its lines lit up again — tablet smoke)
let lastPointer = 'mouse';
document.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType; }, true);
document.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') lastPointer = 'mouse'; }, true);
$('mx-canvas').addEventListener('mouseover', (e) => {
  if (lastPointer !== 'mouse') return;
  const g = (e.target as Element).closest('.mx-card');
  if (!g) return;
  const id = g.getAttribute('data-p');
  const svg = $('mx-canvas').querySelector<SVGSVGElement>('svg.mx-map');
  if (!svg || !id) return;
  focusMap(svg, id);
});
// edge pan: with the mouse near an edge of the canvas the map moves that way, faster the closer to the edge
let panX = 0, panY = 0, panning = false;
function panStep(): void {
  if (panX === 0 && panY === 0) { panning = false; return; }
  $('mx-canvas').scrollBy(panX, panY);
  requestAnimationFrame(panStep);
}
$('mx-canvas').addEventListener('pointermove', (e) => {
  // 0.2.12: a finger never edge-pans (a tap near the edge would start it and nothing would stop it); the finger drags the map itself
  if (e.pointerType !== 'mouse') { panX = 0; panY = 0; return; }
  const b = $('mx-canvas').getBoundingClientRect();
  const EDGE = 70, MAX = 11;
  const speed = (d: number) => (d < EDGE ? Math.round(((EDGE - d) / EDGE) * MAX) : 0);
  panX = speed(e.clientX - b.left) > 0 ? -speed(e.clientX - b.left) : speed(b.right - e.clientX);
  panY = speed(e.clientY - b.top) > 0 ? -speed(e.clientY - b.top) : speed(b.bottom - e.clientY);
  if (!panning && (panX !== 0 || panY !== 0)) { panning = true; requestAnimationFrame(panStep); }
});
$('mx-canvas').addEventListener('mouseleave', () => {
  panX = 0; panY = 0;
  // back to the picked profile, else no focus: the links go behind the cards again
  const svg = $('mx-canvas').querySelector<SVGSVGElement>('svg.mx-map');
  if (svg) focusMap(svg, mxProfile);
});
$('view-model').addEventListener('click', (e) => {
  const el = e.target as Element;
  // GitHub opens in the browser (main.ts sends external links there)
  if (el.closest('a[data-ext]')) return;
  // a property in the profile panel: its definition from the git, open or closed
  const prop = el.closest('#mx-panel li.prop');
  if (prop && !el.closest('.prop-def')) {
    const box = prop.querySelector('.prop-def')!;
    if (box.innerHTML !== '') { box.innerHTML = ''; return; }
    void api.property(mxProfile, prop.getAttribute('data-prop')!).then((d) => { box.innerHTML = d ? propertyDefHtml(d) : '<span class="lvl">not in the model</span>'; });
    return;
  }
  if (el.closest('.prop-def')) return;
  if (el.closest('#mx-panel-close') || (el.closest('#mx-canvas') && !el.closest('.mx-card, .lx-chip'))) { clearMxProfile(); return; }
  // the class panel's tabs: the class, or its file in the git
  const ct = el.closest('#mx-panel [data-ctab]')?.getAttribute('data-ctab');
  if (ct === 'class' || ct === 'file') { clsTab = ct; if (mxProfile !== '') void showMxProfile(mxProfile).then(() => { $('mx-panel').scrollTop = 0; }); return; }
  const p = el.closest('[data-p]')?.getAttribute('data-p');
  if (p) { e.preventDefault(); if (mxMode !== 'profiles') setMxMode('profiles'); void showMxProfile(p); return; }
  const t = el.closest('[data-t]')?.getAttribute('data-t');
  if (t) { e.preventDefault(); mxTopic = t; mxJoin = ''; void showEntity(false); return; }
  // a joined record: its JSON in "Message"; its button opens it in Follow
  const fk = el.closest('[data-follow]')?.getAttribute('data-follow');
  if (fk) {
    followMode = 'orders'; picked = fk;
    for (const b of document.querySelectorAll<HTMLButtonElement>('#follow-mode button')) b.classList.toggle('on', b.dataset['mode'] === 'orders');
    show('follow'); void showPicked(); return;
  }
  const jk = el.closest('[data-j]')?.getAttribute('data-j');
  if (jk) { e.preventDefault(); mxJoin = jk; mxTopic = ''; void showEntity(false); return; }
  const sr = el.closest('[data-sr]')?.getAttribute('data-sr');
  if (sr) { e.preventDefault(); mxSourceRec = sr; void showSource(); return; }
  const ent = el.closest('[data-e]')?.getAttribute('data-e');
  if (ent) {
    e.preventDefault(); mxEntity = ent; mxSource = '';
    void showEntity(true).then(() => { if (mxMode !== 'entities') setMxMode('entities'); else void refresh(); });
    return;
  }
  // the plant tree: a row with children folds out; an instance row opens its detail
  const tr = el.closest('#mx-plant-rows tr');
  const key = tr?.getAttribute('data-key');
  if (tr && key) {
    if (tr.classList.contains('parent')) { if (mxPlantExpanded.has(key)) mxPlantExpanded.delete(key); else mxPlantExpanded.add(key); }
    if (key.startsWith('i:')) { mxEntity = key.slice(2); mxSource = ''; void showEntity(true); }
    if (key.startsWith('s:')) { mxSource = key.slice(2); mxSourceRec = ''; }
    void refresh();
  }
});
$('mx-zoom').addEventListener('input', () => setZoom(Number(($('mx-zoom') as HTMLInputElement).value) / 100));
// 0.2.12 (tablet): the legend behind a button; the large map; the map fills the height; two fingers zoom the map
$('mx-legend-btn').addEventListener('click', () => { const w = $('mx-legend-btn').parentElement!; w.classList.toggle('open'); $('mx-legend-btn').classList.toggle('on', w.classList.contains('open')); });
$('mx-big').addEventListener('click', () => { document.body.classList.toggle('mx-big'); $('mx-big').classList.toggle('on', document.body.classList.contains('mx-big')); sizeMap(); if (mxProfile !== '') centerCard(mxProfile); });
$('mx-models').addEventListener('toggle', () => sizeMap());
addEventListener('resize', () => sizeMap());
let pinch: { d: number; z: number; cx: number; cy: number; sx: number; sy: number } | undefined;
const touchDist = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
$('mx-canvas').addEventListener('touchstart', (e) => {
  if (e.touches.length !== 2) return;
  const box = $('mx-canvas').getBoundingClientRect();
  pinch = { d: touchDist(e.touches), z: mxZoom, cx: (e.touches[0]!.clientX + e.touches[1]!.clientX) / 2 - box.left, cy: (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2 - box.top, sx: $('mx-canvas').scrollLeft, sy: $('mx-canvas').scrollTop };
}, { passive: true });
$('mx-canvas').addEventListener('touchmove', (e) => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  // while the fingers move the drawn map only scales (cheap); the redraw at the new zoom comes when they lift
  const k = Math.min(2, Math.max(0.3, pinch.z * touchDist(e.touches) / pinch.d)) / pinch.z;
  const svg = $('mx-canvas').querySelector<SVGSVGElement>('svg.mx-map');
  if (svg) { svg.style.transformOrigin = `${pinch.sx + pinch.cx}px ${pinch.sy + pinch.cy}px`; svg.style.transform = `scale(${k})`; }
}, { passive: false });
$('mx-canvas').addEventListener('touchend', (e) => {
  if (!pinch || e.touches.length >= 2) return;
  const svg = $('mx-canvas').querySelector<SVGSVGElement>('svg.mx-map');
  const k = svg?.style.transform ? Number(/scale\(([\d.]+)\)/.exec(svg.style.transform)?.[1] ?? 1) : 1;
  const p = pinch; pinch = undefined;
  if (k === 1) return;
  // the point under the fingers stays under the fingers
  const box = $('mx-canvas');
  const fx = (p.sx + p.cx) / box.scrollWidth, fy = (p.sy + p.cy) / box.scrollHeight;
  setZoom(p.z * k, false);   // no re-centring on the picked card while zooming by hand
  box.scrollLeft = fx * box.scrollWidth - p.cx; box.scrollTop = fy * box.scrollHeight - p.cy;
});
$('am-pick').addEventListener('change', drawAttrMapping);
$('am-search').addEventListener('input', drawAttrMapping);
$('platform').addEventListener('change', () => { void refresh(); });
$('follow-mode').addEventListener('click', (e) => {
  const m = (e.target as HTMLElement).dataset['mode'];
  if (m !== 'orders' && m !== 'decisions') return;
  followMode = m; picked = '';
  for (const b of document.querySelectorAll<HTMLButtonElement>('#follow-mode button')) b.classList.toggle('on', b.dataset['mode'] === m);
  ($('article') as HTMLInputElement).style.display = m === 'orders' ? '' : 'none';
  void refreshFollow();
});
$('pick').addEventListener('click', (e) => {
  const li = (e.target as HTMLElement).closest('li');
  const k = li?.dataset['k'];
  if (k === undefined) return;
  picked = k;
  void refreshFollow(); void showPicked();
});
$('article').addEventListener('input', () => { void refreshFollow(); });
const field = (form: string, name: string): HTMLInputElement => $<HTMLFormElement>(form).elements.namedItem(name) as HTMLInputElement;
// finding 6 (0.2.15): the page never holds a stored secret. The saved connection the form was filled from goes with Connect and Save
// (stored: its name); the main process puts in its stored password / access key — only for the kind and URL it was saved with
let filledFrom: { name: string; connect: PublicConnect } | undefined;
const KEY_PLACEHOLDER = field('connect', 'accessKey').placeholder;
const formKind = (): 'nats' | 'mqtt' | 'kafka' => { const v = document.querySelector<HTMLInputElement>('#connect input[name=kind]:checked')?.value; return v === 'mqtt' || v === 'kafka' ? v : 'nats'; };
// the saved connection the form still stands for (the same kind and URL)
const storedMatch = () => (filledFrom !== undefined && sameBroker(filledFrom.connect, { kind: formKind(), url: field('connect', 'url').value }) ? filledFrom : undefined);
function connectHints(): void {
  const m = storedMatch();
  const pw = m?.connect.hasPassword === true, key = m?.connect.hasAccessKey === true;
  field('connect', 'password').placeholder = pw ? 'stored · leave empty to use it' : '';
  field('connect', 'accessKey').placeholder = key ? 'stored · leave empty to use it' : KEY_PLACEHOLDER;
  $('conn-stored').classList.toggle('hidden', !pw && !key);
  $('conn-stored-what').textContent = pw && key ? 'A password and an access key are' : pw ? 'A password is' : 'An access key is';
  // finding 17: a password or key over a connection without TLS — one line says so
  const typed = field('connect', 'password').value.trim() !== '' || field('connect', 'accessKey').value.trim() !== '';
  const warn = clearTransportWarning({ kind: formKind(), url: field('connect', 'url').value, caFile: field('connect', 'caFile').value.trim() !== '', credentials: typed || pw || key });
  $('conn-warn').textContent = warn ?? '';
  $('conn-warn').classList.toggle('hidden', warn === undefined);
}
/** the form as a connect request: what is typed, and the saved connection whose stored secrets fill what is left empty */
function formConnect(): ConnectRequest {
  const c: ConnectRequest = { kind: formKind(), url: field('connect', 'url').value.trim() };
  for (const k of ['user', 'password', 'credsFile', 'caFile', 'registryUrl', 'accessKey'] as const) { const v = field('connect', k).value.trim(); if (v !== '') c[k] = v; }
  const m = storedMatch();
  if (m !== undefined) c.stored = m.name;
  return c;
}
/** fills the form from a saved connection: its fields, never a secret — the secret fields stay empty, the hints say what is stored */
function putConnect(name: string | undefined, c: PublicConnect): void {
  for (const r of document.querySelectorAll<HTMLInputElement>('#connect input[name=kind]')) r.checked = r.value === c.kind;
  for (const k of ['url', 'user', 'credsFile', 'caFile', 'registryUrl'] as const) field('connect', k).value = c[k] ?? '';
  field('connect', 'password').value = '';
  field('connect', 'accessKey').value = '';
  filledFrom = name !== undefined ? { name, connect: c } : undefined;
  connectHints();
}
for (const ev of ['input', 'change']) $('connect').addEventListener(ev, () => connectHints());
// finding 3 (0.2.15): the stored git token stays in the main process — the page knows only for which origin one is stored, and with an
// empty token field asks to use it (the main process does so only at that origin)
let tokenStored: string | undefined;
let dirHost = '';
const tokenTyped = () => field('model', 'token').value.trim();
const useStoredToken = () => tokenStored !== undefined && tokenTyped() === '';
function tokenHints(): void {
  const here = tokenStored !== undefined && httpsOrigin(field('model', 'dir').value) === tokenStored;
  field('model', 'token').placeholder = here ? 'stored · leave empty to use it' : 'read-only access token';
  $('token-stored').classList.toggle('hidden', tokenStored === undefined);
  $('token-stored-at').textContent = tokenStored !== undefined ? hostOf(tokenStored) : '';
}
// a token typed for one host never goes along to another: the field empties when the model URL's host changes
function dirChanged(): void {
  const h = hostOf(field('model', 'dir').value);
  if (h !== dirHost && dirHost !== '') field('model', 'token').value = '';
  dirHost = h;
  tokenHints();
}
field('model', 'dir').addEventListener('input', () => tokenHints());
$('token-forget').addEventListener('click', (e) => {
  e.preventDefault();
  tokenStored = undefined;
  tokenHints();
  const msg = $('model-msg'); msg.className = 'msg'; msg.textContent = 'The stored token is not used any more — Use model removes it from this computer.';
});
/** after a model was used: the token typed for it is now stored in the main process (unless there is no keychain) — the field empties */
async function tokenAfterUse(r: { secretsStored?: false }): Promise<string> {
  const typed = tokenTyped() !== '';
  const m = (await api.settings()).model;
  tokenStored = m?.hasToken === true ? m.tokenOrigin : undefined;
  if (typed && r.secretsStored !== false && tokenStored === httpsOrigin(field('model', 'dir').value)) field('model', 'token').value = '';
  tokenHints();
  return r.secretsStored === false ? ' · the token is not stored: no keychain on this computer' : '';
}
// reads the versions (release tags, a branch) of the folder or URL; true when the release list is filled
// 0.7.2-j: only the newest reading writes the lists — a slow older one (the start's fetch from GitHub) never replaces a newer one
let readSeq = 0;
const readTags = async (): Promise<boolean> => {
  const mine = ++readSeq;
  const dir = field('model', 'dir').value.trim();
  const msg = $('model-msg');
  if (dir === '') { msg.className = 'msg err'; msg.textContent = 'enter uns-as-code:, a folder or the URL of your model git'; return false; }
  msg.className = 'msg'; msg.textContent = /^https?:\/\//i.test(dir) ? 'fetching …' : /^uns-as-code:/i.test(dir) ? 'reading the model from UNS-as-Code …' : 'reading versions …';
  const r = await api.openModel(dir, tokenTyped(), useStoredToken());
  if (mine !== readSeq) return false;
  if (!r.ok) { $('tag').innerHTML = ''; msg.className = 'msg err'; msg.textContent = r.message; return false; }
  // a branch has no version: it is the state of that branch, not a release
  $('tag').innerHTML = r.tags.map((t) => `<option value="${esc(t.name)}">${esc(t.name)}${t.version === '' ? ' (branch)' : ''} · ${esc(t.date.slice(0, 10))} · ${esc(t.author)}</option>`).join('');
  $('site').innerHTML = r.sites.map((s) => `<option>${esc(s)}</option>`).join('');
  const releases = r.tags.filter((t) => t.version !== '').length;
  msg.className = r.offline ? 'msg err' : 'msg';
  msg.textContent = `${releases} release tags${r.tags[0]!.version === '' ? ` · branch ${r.tags[0]!.name}` : ` · newest ${r.tags[0]!.name}`}`
    + (r.offline ? ` · offline, the copy fetched before (${r.offline})` : '');
  return true;
};
// 0.7.2-j (opt-b3 finding 17.11.2026, the status showed "model next" though another model was in use): the start uses the model of last
// time by itself once its versions are read — on a slow git (the default from GitHub) that came AFTER the user's own pick and replaced
// it. Every touch of the model form counts; the start's own use only runs while nobody touched it.
let modelTouched = false;
$<HTMLFormElement>('model').addEventListener('input', () => { modelTouched = true; });
$<HTMLFormElement>('model').addEventListener('change', () => { modelTouched = true; });
$('open-model').addEventListener('click', () => { modelTouched = true; void readTags(); });
field('model', 'dir').addEventListener('change', () => { dirChanged(); void readTags(); });
$<HTMLFormElement>('model').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (($('tag') as HTMLSelectElement).value === '' && !(await readTags())) return;
  const f = new FormData(e.target as HTMLFormElement);
  const msg = $('model-msg');
  const r = await api.useModel(String(f.get('dir') ?? '').trim(), String(f.get('tag') ?? ''), String(f.get('site') ?? ''), tokenTyped(), useStoredToken());
  if (!r.ok) { msg.className = 'msg err'; msg.textContent = r.message; return; }
  heroAt = 0;
  const tokenNote = await tokenAfterUse(r);
  msg.className = 'msg ok'; msg.textContent = `model in use · ${String(f.get('tag'))} @${r.commit.slice(0, 7)}${r.problems > 0 ? ` · ${r.problems} files it could not use (see Gaps)` : ''}${tokenNote}`;
  void refresh();
});
// Reload model: fetch the git again (a URL) or read the folder again, and use the same release or branch and site —
// a change pushed to the model git shows without restarting the app
async function reloadModel(): Promise<void> {
  const tag = ($('tag') as HTMLSelectElement).value, site = ($('site') as HTMLSelectElement).value;
  const msg = $('model-msg'), mx = $('mx-reload-msg');
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.reload-model')];
  const say = (cls: string, text: string) => { msg.className = `msg ${cls}`; msg.textContent = text; mx.textContent = text; mx.className = `lvl ${cls}`; };
  if (field('model', 'dir').value.trim() === '' || tag === '') { say('err', 'no model in use: enter the folder or URL and use a release first'); return; }
  const before = (await api.status()).model?.commit;
  for (const b of buttons) { b.disabled = true; b.textContent = 'Reloading …'; }
  try {
    if (!(await readTags())) { mx.textContent = msg.textContent; mx.className = 'lvl err'; return; }
    const sel = $('tag') as HTMLSelectElement;
    if (![...sel.options].some((o) => o.value === tag)) { say('err', `${tag} is gone from the model`); return; }
    sel.value = tag;
    if ([...($('site') as HTMLSelectElement).options].some((o) => o.value === site)) ($('site') as HTMLSelectElement).value = site;
    const r = await api.useModel(field('model', 'dir').value.trim(), tag, ($('site') as HTMLSelectElement).value, tokenTyped(), useStoredToken());
    if (!r.ok) { say('err', r.message); return; }
    heroAt = 0;
    await tokenAfterUse(r);
    const at = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    say('ok', r.commit === before ? `reloaded ${at} · ${tag} @${r.commit.slice(0, 7)} · no change in the git`
      : `reloaded ${at} · ${tag} @${r.commit.slice(0, 7)} · new (was @${(before ?? '').slice(0, 7)})${r.problems > 0 ? ` · ${r.problems} files it could not use` : ''}`);
    void refresh();
  } finally {
    for (const b of buttons) { b.disabled = false; b.textContent = 'Reload model'; }
  }
}
for (const b of document.querySelectorAll('button.reload-model')) b.addEventListener('click', () => { void reloadModel(); });
$<HTMLFormElement>('connect').addEventListener('submit', async (e) => {
  e.preventDefault();
  const req = formConnect();
  const msg = $('connect-msg');
  const button = $<HTMLButtonElement>('connect').querySelector<HTMLButtonElement>('button[type=submit]')!;
  // the wait is visible: the button is busy, a spinner runs, the seconds count up and the status in the bar says connecting
  connectingSince = Date.now();
  button.disabled = true; button.textContent = 'Connecting …';
  const tick = () => {
    const s = Math.floor((Date.now() - connectingSince) / 1000);
    msg.className = 'msg busy';
    msg.innerHTML = `<span class="spin"></span><span><b>Logging in to ${esc(req.url)}</b> · ${s} s<br><span class="muted">then the Topics tab opens and shows the scan of what the broker holds</span></span>`;
  };
  tick();
  const timer = setInterval(tick, 1000);
  void refresh();
  const r = await api.connect(req).finally(() => { clearInterval(timer); connectingSince = 0; button.disabled = false; button.textContent = 'Connect'; });
  if (r.ok) { msg.className = 'msg ok'; msg.textContent = `connected to ${r.url}`; show('topics'); }
  else { msg.className = 'msg err'; msg.textContent = r.reason === 'full' ? r.message : `${r.reason}: ${r.message}`; }
  void refresh();
});
$('disconnect').addEventListener('click', async () => { await api.disconnect(); expanded.clear(); $('connect-msg').textContent = ''; void refresh(); });
// the last input comes back: the connect form as it was, and the model with its release (or branch) and site picked again.
// Split by task, each part a named function, so the start reads as a list of steps.
type Saved = Awaited<ReturnType<typeof api.settings>>;
// the saved connections, shared by the pick list, Save and Delete
let conns: NonNullable<Saved['connections']> = [];
/** the saved connections fill the form by name; Save and Delete keep the list and the form in step */
function setupConnections(saved: Saved): void {
  conns = saved.connections ?? [];
  const fillPick = () => { $('conn-pick').innerHTML = '<option value="">— none —</option>' + conns.map((c) => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join(''); };
  const note = (t: string) => { $('conn-note').textContent = t; $('conn-note').classList.toggle('hidden', t === ''); };
  // finding 21: without a keychain nothing secret is stored — said once, above the forms
  $('keychain').classList.toggle('hidden', saved.keychain !== false);
  fillPick();
  ($('conn-pick') as HTMLSelectElement).onchange = () => { const c = conns.find((x) => x.name === ($('conn-pick') as HTMLSelectElement).value); if (c) { putConnect(c.name, c.connect); ($('conn-name') as HTMLInputElement).value = c.name; note(''); } };
  $('conn-save').onclick = async () => {
    const name = ($('conn-name') as HTMLInputElement).value.trim();
    const r = await api.saveConnection(name, formConnect());
    if (!r.ok) { note(r.message); return; }
    conns = (await api.settings()).connections ?? []; fillPick(); ($('conn-pick') as HTMLSelectElement).value = name;
    // the form now stands for the saved connection; what was typed is stored in the main process and leaves the page
    const c = conns.find((x) => x.name === name);
    if (c !== undefined) {
      filledFrom = { name, connect: c.connect };
      if (r.secretsStored !== false) { field('connect', 'password').value = ''; field('connect', 'accessKey').value = ''; }
    }
    connectHints();
    note(`Saved as “${name}”.${r.secretsStored === false ? ' Its password / access key is not stored: no keychain on this computer.' : ''}`);
  };
  $('conn-del').onclick = async () => {
    const name = ($('conn-pick') as HTMLSelectElement).value; if (name === '') return;
    await api.deleteConnection(name); conns = (await api.settings()).connections ?? []; fillPick();
    if (filledFrom?.name === name && !conns.some((c) => c.name === name)) { filledFrom = undefined; connectHints(); }
    note(conns.some((c) => c.name === name) ? `“${name}” is built in and stays.` : `“${name}” deleted.`);
  };
  $('conn-forget').addEventListener('click', (e) => {
    e.preventDefault();
    const name = filledFrom?.name;
    filledFrom = undefined; connectHints();
    note(`The stored password / access key${name ? ` of “${name}”` : ''} is not used any more — Save removes it from this computer.`);
  });
}
/** 0.2.0 U1: a newer release on GitHub — a note with its page; "don't check again" switches the question off */
function setupUpdateCheck(): void {
  // Check once at startup and then periodically, so an app that stays open for days still shows a new release.
  const askUpdate = () => void api.update().then((u) => {
    if (!u.available) return;
    const b = $('update');
    b.innerHTML = `<b>UNS-as-Code Explorer ${esc(u.available.version)} is available.</b> <a href="${esc(u.available.page)}" target="_blank">Download it</a> · <a href="#" id="upd-off">Don't check for new versions</a>`;
    b.classList.remove('hidden');
    $('upd-off').onclick = (e) => { e.preventDefault(); void api.setUpdateCheck(false); b.classList.add('hidden'); };
  });
  askUpdate();
  setInterval(askUpdate, UPDATE_EVERY_MS);
  $('use-activation').onclick = async () => {
    const r = await api.useDemoActivation();
    if (!r.ok) { $('connect-msg').textContent = r.message; return; }
    await api.disconnect();
    location.reload();
  };
}
/** 0.2.21: a download with an activation asks once at the first start — then the page starts again with its key (connects by itself) */
function setupActivation(saved: Saved): void {
  if (saved.activation?.needed !== true) return;
  const a = $<HTMLDialogElement>('activate');
  // activated before: the next 2-hour session — the e-mail field stays (owner 23.11. and 26.11.2026: the activation always offers it)
  if (saved.activation.again === true) {
    $('act-title').innerHTML = 'Start a <span>2-hour demo session</span>';
    $('act-text').textContent = 'The Explorer connects to our simulated plant — the UNS-as-Code demo broker — for the next 2 hours. No account, no password; the e-mail is optional.';
    $('act-go').textContent = 'Start';
  }
  const am = (t: string, err = true) => { $('act-msg').textContent = t; $('act-msg').className = `msg ${err ? 'err' : 'ok'}`; };
  const go = async (o: { email?: string; consent?: boolean }) => {
    const buttons = [$<HTMLButtonElement>('act-go'), $<HTMLButtonElement>('act-later')];
    for (const b of buttons) b.disabled = true;
    am('activating …', false);
    const r = await api.activate(o);
    for (const b of buttons) b.disabled = false;
    if (!r.ok) { am(r.message); return; }
    am('Activated — connecting …', false);
    setTimeout(() => location.reload(), 600);
  };
  // the e-mail is optional, so the way without it connects just the same. Esc closes the window for a person with a broker of their own
  $('act-later').onclick = () => void go({});
  $('act-go').onclick = () => {
    const email = ($('act-email') as HTMLInputElement).value.trim(), consent = ($('act-consent') as HTMLInputElement).checked;
    if (email !== '' && !consent) { am('Tick the box to send your e-mail — or empty the field.'); return; }
    void go(email !== '' ? { email, consent } : {});
  };
  a.showModal();
}
/** 0.2.0 N1: what changed in this version, until "don't show again" is ticked for it */
function showWhatsNew(saved: Saved): void {
  const news = whatsNewFor(__APP_VERSION__, saved.whatsNewSeen, parseChangelog(__CHANGELOG__));
  if (!news) return;
  const d = $<HTMLDialogElement>('whatsnew');
  $('wn-title').textContent = `What's new in ${__APP_LABEL__}`;
  $('wn-list').innerHTML = news.map((l) => `<li>${changeHtml(l, esc)}</li>`).join('');
  $('wn-close').onclick = () => { if (($('wn-hide') as HTMLInputElement).checked) void api.dismissWhatsNew(__APP_VERSION__); d.close(); };
  // owner 23.11.2026 („wo ist die … email“): the activation with its e-mail field comes first — What's new lay over it; it waits until
  // the activation is closed (after an activation the page starts again and shows it then)
  const act = $<HTMLDialogElement>('activate');
  if (act.open) act.addEventListener('close', () => d.showModal(), { once: true }); else d.showModal();
}
/** 0.2.21 (owner 18.11.2026: "pop-up beim start, dass nur bis zum 31.12. unser SIM NATS verbunden werden kann"): the day the demo's key
 *  ends (from the key, never from the code) — after What's new, until "don't show again" for that day */
function showDemoNotice(saved: Saved): void {
  const until = saved.demoUntil;
  if (until === undefined || saved.demoNoticeSeen === until) return;
  const n = $<HTMLDialogElement>('demo-notice');
  const day = new Date(until + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  $('dn-until').textContent = day; $('dn-until2').textContent = day;
  $('dn-close').onclick = () => { if (($('dn-hide') as HTMLInputElement).checked) void api.dismissDemoNotice(until); n.close(); };
  const wn = $<HTMLDialogElement>('whatsnew');
  if (wn.open) wn.addEventListener('close', () => n.showModal(), { once: true }); else n.showModal();
}
/** the connect form as it was last time; the connection that worked is connected again by itself */
function restoreConnect(saved: Saved): void {
  if (!saved.connect) return;
  const c = saved.connect;
  // the form opens on the demo (0.2.3 UX-AK2) and stands for its built-in entry: its kept key is used without reaching the page
  putConnect(conns.find((x) => sameBroker(x.connect, c))?.name, c);
  // 0.2.2 UX-AK1 (owner 28.10.2026): the connection that worked last time is connected again by itself
  if (saved.autoConnect === true) $<HTMLFormElement>('connect').requestSubmit();
}
/** the model of last time: its release (or branch) and site are picked again, and it is used again unless the user touched the form */
async function restoreModel(saved: Saved): Promise<void> {
  if (!saved.model || modelTouched) return;
  field('model', 'dir').value = saved.model.source;
  dirHost = hostOf(saved.model.source);
  tokenStored = saved.model.hasToken === true ? saved.model.tokenOrigin : undefined;
  tokenHints();
  if (!(await readTags()) || modelTouched) return;
  const pick = (id: string, v: string | undefined) => { const sel = $(id) as HTMLSelectElement; if (v !== undefined && [...sel.options].some((o) => o.value === v)) sel.value = v; };
  pick('tag', saved.model.ref);
  pick('site', saved.model.site);
  // 0.2.19 (18.11.2026): no site saved — none is sent; the app takes the model's only site or names its sites
  if (saved.model.site === undefined) ($('site') as HTMLSelectElement).value = '';
  // the model used last is used again; connecting stays a click
  if (($('tag') as HTMLSelectElement).value === saved.model.ref && !modelTouched) $<HTMLFormElement>('model').requestSubmit();
}
void (async () => {
  const saved = await api.settings();
  hasActivation = saved.activation !== undefined;
  setupConnections(saved);
  setupUpdateCheck();
  setupActivation(saved);
  showWhatsNew(saved);
  showDemoNotice(saved);
  restoreConnect(saved);
  await restoreModel(saved);
})();
// 0.2.21: a new 2-hour demo session after the last one ended
$('demo-reconnect').addEventListener('click', () => {
  ($('demo-reconnect') as HTMLButtonElement).disabled = true;
  $('demo-reconnect-msg').textContent = 'connecting …';
  void api.demoReconnect().then((r) => {
    ($('demo-reconnect') as HTMLButtonElement).disabled = false;
    $('demo-reconnect-msg').textContent = r.ok ? '' : r.message;
  });
});
// one refresh at a time: a slow answer (gaps on a big hub) never piles up calls behind it
let refreshing = false;
setInterval(() => {
  if (refreshing) return;
  refreshing = true;
  void refresh().finally(() => { refreshing = false; });
}, 1000);

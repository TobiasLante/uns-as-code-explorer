// 0.2.21 (owner 18.11.2026: "Das Compare muss aber ein super mega design haben" · "wir machen zwei session"): the Compare stage — two
// Claude Code sessions side by side, live. Every text from Claude is escaped before the few marks below are drawn.
import type { CompareRunState, LaneState } from '../main/compare-run.ts';
import type { ExplorerApi } from '../main/api.ts';
import type { RecipeLine } from '../main/export-lane.ts';

type Q = Awaited<ReturnType<ExplorerApi['compareQuestions']>>[number];
type Claims = NonNullable<CompareRunState['claims']>['plain'];

/** a recipe row to mark: the record holds rows the export does not, or the ERP queried by the key gave rows the record does not hold */
const recipeRowShort = (r: RecipeLine) => r.rows < r.inRecord || (r.key !== undefined && r.inRecord < (r.asked ?? r.rows));
/** Builds the "what this side was given" block of one lane, so the page never hides which inputs an answer was based on: the lane's
 *  files, and for the export side the recipe with what the record holds beside it (for the plant side, the work record's counts).
 *  @param st    the run's state
 *  @param lane  which side to describe
 *  @param esc   escapes a text before it goes into the HTML
 *  @returns the summary line and the HTML body, or undefined while the run has no inputs yet */
export function inputsHtml(st: CompareRunState, lane: 'plain' | 'plant', esc: (t: string) => string): { summary: string; body: string } | undefined {
  const inp = st.inputs;
  if (inp === undefined) return undefined;
  const files = inp[lane];
  const rows = files.map((f) => `<tr><td>${esc(f.name)}</td><td class="n">${f.rows > 0 ? f.rows.toLocaleString('en') : ''}</td><td>${esc(f.what)}</td></tr>`).join('');
  let body = `<table class="plain"><tbody>${rows}</tbody></table>`;
  if (lane === 'plain' && inp.recipe.length > 0) {
    body += `<h4>Export recipe — as a person pulls it</h4><table class="plain recipe"><thead><tr><th>system</th><th>searched</th><th>export</th><th>the record holds</th></tr></thead><tbody>`
      + inp.recipe.map((r) => `<tr class="${recipeRowShort(r) ? 'less' : ''}"><td>${esc(r.system)}</td><td>${esc(r.search)}</td><td class="n">${r.rows.toLocaleString('en')}${r.asked !== undefined ? ` (${r.asked.toLocaleString('en')} in the question's period)` : ''}</td><td class="n">${r.inRecord.toLocaleString('en')}</td></tr>`).join('')
      + '</tbody></table><p class="muted small">Plus the historian: the signals of the machines these exports name, under those names. Marked: rows the record holds but the export does not, and ERP rows found by the key that the record does not hold.</p>';
  }
  if (lane === 'plant' && inp.record !== undefined) {
    body += `<h4>ISA-95 work record ${esc(inp.record.spec)} · ${esc(inp.record.anchor)}</h4><p class="small">` + Object.entries(inp.record.counts).map(([k, v]) => `${esc(k)} <b>${v.toLocaleString('en')}</b>`).join(' · ') + '</p>'
      // the record's own notes, with the systems it holds fewer of than the ERP by the same key (keyShortfall), so a gap is visible
      + ((inp.record.notes ?? []).length > 0 ? `<ul class="small">${(inp.record.notes ?? []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '');
  }
  const n = files.reduce((a, f) => a + f.rows, 0);
  return { summary: `What this side was given · ${files.length} input${files.length === 1 ? '' : 's'}${n > 0 ? `, ${n.toLocaleString('en')} rows` : ''}`, body };
}

/** whether the page keeps asking for the answer check once both answers have ended
 *  @param st       the run's state
 *  @param endedAt  when both answers had ended (ms)
 *  @param now      the time now (ms) */
export function waitForCheck(st: Pick<CompareRunState, 'checking' | 'inputs' | 'claims' | 'claimsNote'>, endedAt: number, now: number): boolean {
  // the record asked again: as long as the app says so
  if (st.checking === true) return true;
  return st.inputs?.record !== undefined && st.claims === undefined && st.claimsNote === undefined && now - endedAt < 120_000;
}

/** 0.2.22 rc8 (owner 21.11.2026 „ja“): the IDs of an answer against the work record — the same rule for both sides */
/** the evaluation of both answers, once both have ended (owner 21./22.11.2026: „wo ist die bewertung … unten“, „die bewertung … ist sinnfrei“):
 *  the core facts of the case, taken from the ISA-95 work record by a fixed rule, and whether each answer states them; then the IDs an
 *  answer names that exist nowhere. No seconds, no call counts — they say nothing about the answer. */
export function verdictHtml(st: CompareRunState, esc: (t: string) => string): string {
  const ended = (['plain', 'plant'] as const).every((l) => ['done', 'failed', 'stopped'].includes(st.lanes[l].status));
  if (!ended) return '';
  const f = st.facts;
  if (f?.plain === undefined || f.plant === undefined) {
    const note = st.claimsNote ?? (st.checking === true ? 'The work record could not be built while preparing — asking UNS-as-Code for it again, then checking both answers …' : st.inputs?.record === undefined ? 'No work record for this question — nothing to check the answers against.' : 'Checking both answers against the work record …');
    return `<h3>Evaluation</h3><p class="verdict-note">${esc(note)}</p>`;
  }
  const n = f.plain.facts.length;
  // owner 24.11.2026 on the names question („0 of 0 … das gibt es öfters“): a question whose work record gives no core facts by the fixed rule
  // (the site's questions: morning report, machine names) shows no empty score — it says so, and the ID check stays
  if (n === 0) {
    const unk0 = (l: 'plain' | 'plant') => st.claims?.[l]?.unknown.length ?? 0;
    return `<h3>Evaluation</h3><p class="verdict-note">This question has no core facts that a fixed rule can take from its work record — compare the two answers yourself.</p>`
      + `<table><thead><tr><th></th><th>Export</th><th>+ UNS-as-Code</th></tr></thead><tbody><tr class="sum"><td>IDs made up or mistyped</td><td>${unk0('plain')}</td><td>${unk0('plant')}</td></tr></tbody></table>`;
  }
  const mark = (hit: boolean) => (hit ? '<td class="hit">✓</td>' : '<td class="miss">✗</td>');
  const score = (x: { hits: number }, other: { hits: number }) => `<td class="${x.hits > other.hits ? 'win' : ''}">${x.hits} of ${n}</td>`;
  const unk = (l: 'plain' | 'plant') => st.claims?.[l]?.unknown.length ?? 0;
  const rows = f.plain.facts.map((x, i) => `<tr><td>${esc(x.label)} <span class="exp">${esc(x.expect)}</span></td>${mark(x.hit)}${mark(f.plant!.facts[i]?.hit ?? false)}</tr>`).join('');
  return `<h3>Evaluation · core facts of the case</h3><table><thead><tr><th>From the ISA-95 work record</th><th>Export</th><th>+ UNS-as-Code</th></tr></thead><tbody>`
    + `<tr class="sum"><td>Core facts stated</td>${score(f.plain, f.plant)}${score(f.plant, f.plain)}</tr>${rows}`
    + `<tr class="sum"><td>IDs made up or mistyped</td><td class="${unk('plain') < unk('plant') ? 'win' : ''}">${unk('plain')}</td><td class="${unk('plant') < unk('plain') ? 'win' : ''}">${unk('plant')}</td></tr>`
    + `</tbody></table><p class="verdict-note">The facts come from the work record, the check is a fixed rule — the same for both answers. No AI grades here.</p>`;
}

export function claimsHtml(c: Claims | undefined, esc: (t: string) => string): string {
  if (c === undefined) return '';
  const list = (xs: string[]) => esc(xs.slice(0, 30).join(', ') + (xs.length > 30 ? ` … (+${xs.length - 30})` : ''));
  // the record's objects per ISA-95 type and how many of them the answer names by ID — an answer may sum up 1,515 lots in one line, so
  // this is a count, not a fault (own 8D run 21.11.: "1,514 of 1,515 not named" read as an error)
  const missed = Object.entries(c.missed).filter(([, m]) => m.of > 0).sort((a, b) => b[1].of - a[1].of).slice(0, 5)
    .map(([t, m]) => `${esc(t)} ${(m.of - m.missed).toLocaleString('en')} of ${m.of.toLocaleString('en')}`).join(' · ');
  return `<div class="claims-row"><span class="claims-label">IDs checked:</span>`
    + `<span class="c-ok" title="${list(c.proven)}">✓ ${c.proven.length} proven</span>`
    + `<span class="c-warn" title="${list(c.unrelated)}">⚠ ${c.unrelated.length} not tied to this case</span>`
    + `<span class="c-bad" title="${list(c.unknown)}">✗ ${c.unknown.length} unknown</span>`
    + (missed !== '' ? `<span class="claims-more" title="named by ID, of the record's objects: ${missed.replace(/<[^>]+>/g, '')}">ⓘ</span>` : '') + '</div>';
}
const STATUS: Record<LaneState['status'], string> = { starting: 'starting', thinking: 'thinking', tool: 'looking it up', writing: 'writing', done: 'done', failed: 'stopped with an error', stopped: 'stopped' };

/** a part of the answer frame (compare-run.ts promptFor: "1. Short answer", "2. Facts", "3. What cannot be answered"), alone on its line,
 *  bold or not ("1. **Short answer**", QA #700) */
const ANSWER_PART = /^\s*(?:\*\*)?([123]\.)\s+(?:\*\*)?(Short answer|Facts|What cannot be answered)(?:\*\*)?\s*$/i;

/** the answer as HTML: escaped, then headings, lists, tables, **bold**, `code` — nothing else */
export function answerHtml(text: string, esc: (t: string) => string): string {
  const inline = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out: string[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]!)) { const r = lines[i]!.trim().slice(1, -1).split('|').map((c) => c.trim()); if (!r.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(r); i++; }
      i--;
      out.push(`<table>${rows.map((r, n) => `<tr>${r.map((c) => (n === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`)).join('')}</tr>`).join('')}</table>`);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) { out.push(`<h4>${inline(h[2]!)}</h4>`); continue; }
    // the three parts of the answer frame both sessions are given are its headings, not a list (QA review 0.3.1: "• Short answer")
    const part = ANSWER_PART.exec(l);
    if (part) { out.push(`<h4>${inline(`${part[1]!} ${part[2]!}`)}</h4>`); continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]!)) { items.push(`<li>${inline(lines[i]!.replace(/^\s*([-*]|\d+\.)\s+/, ''))}</li>`); i++; }
      i--;
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }
    if (l.trim() === '') continue;
    out.push(`<p>${inline(l)}</p>`);
  }
  return out.join('');
}

/** what the stats say of an answer: the sources it names (model and export files), what it says it cannot know */
export function answerStats(l: LaneState): { seconds: number; tools: number; plantTools: number; sources: number; relations: number; unknowns: number } {
  const files = new Set((l.text.match(/\b[\w./-]+\.(?:json|csv|md)\b/g) ?? []).map((f) => f.split('/').pop()!));
  // what it says it cannot know: "unknown", "cannot be answered", "can't say", "not recorded", "no record of" …
  const unknowns = (l.text.match(/\b(?:unknown|unclear|not (?:known|loaded|available|recorded|traceable|in the (?:data|exports|files|model))|cannot (?:be )?(?:tell|say|determine|answer(?:ed)?|trace[d]?|confirm(?:ed)?)|can['’]t (?:say|tell|determine|confirm)|no (?:data|record|file|export|relation)s? (?:for|on|about|records|that))\b/gi) ?? []).length;
  // the ISA-95 relations it names (the model's edge names: RESPONDS_TO, PART_OF, DEFINED_BY …)
  const relations = new Set(l.text.match(/\b[A-Z]{2,}(?:_[A-Z]{2,})+\b/g) ?? []).size;
  return { seconds: Math.round(l.ms / 100) / 10, tools: l.tools.length, plantTools: l.tools.filter((t) => t.plant).length, sources: files.size, relations, unknowns };
}

/** the tool calls of a lane: the newest first, at most six, the rest counted (owner 19.11.2026: "die skills laufen aus dem fenster rechts
 *  raus"); only the newest one is marked to pop in */
export function toolsHtml(tools: { name: string; detail: string; plant: boolean }[], esc: (t: string) => string): string {
  const shown = [...tools].reverse().slice(0, 6);
  return shown.map((t, i) => `<span class="pill${t.plant ? ' plant' : ''}${i === 0 ? ' newest' : ''}" title="${esc(t.detail)}">${esc(t.name)}${t.detail ? `<i>${esc(t.detail)}</i>` : ''}</span>`).join('')
    + (tools.length > shown.length ? `<span class="pill more">+${tools.length - shown.length}</span>` : '');
}

type Dom = <T extends HTMLElement>(id: string) => T;
type Esc = (t: string) => string;
type Mode = 'desktop-two' | 'desktop-seq' | 'live';
type Check = { id: string; ok: boolean; text: string; fix?: string };

function renderLane($: Dom, esc: Esc, l: LaneState, live: boolean): void {
  const el = $(`lane-${l.lane}`);
  const f = (k: string) => el.querySelector<HTMLElement>(`[data-f="${k}"]`)!;
  const running = !['done', 'failed', 'stopped'].includes(l.status);
  el.classList.toggle('running', running && live);
  el.classList.toggle('done', l.status === 'done');
  // owner 21.11.2026 („überfrachtet … aufräumen“): time and tool calls in the status, no row of figures below the answer
  const secs = `${(l.ms / 1000).toFixed(0)} s`;
  f('status').textContent = l.status === 'failed' && l.error ? `error: ${l.error}` : `${STATUS[l.status] ?? l.status}${l.ms > 0 ? ` · ${secs}` : ''}${l.tools.length > 0 ? ` · ${l.tools.length} calls` : ''}`;
  f('status').title = l.status === 'failed' && l.error ? l.error : '';
  f('status').className = `lane-status s-${l.status}`;
  f('tools').dataset['n'] = l.tools.length === 0 ? '' : `${l.tools.length} tool call${l.tools.length === 1 ? '' : 's'}`;
  // 0.2.21 (owner 19.11.2026: "fehler prominent darstellen"): refused / timed-out tool calls in the lane head, with their reasons
  const probs = l.problems ?? [];
  // laptop run 19.11.2026: a failed call that was neither refused nor timed out showed "0 refused · 0 timed out" — each kind counted, only
  // the kinds that occur named
  const nRef = probs.filter((p) => /^refused/.test(p.why)).length, nTo = probs.filter((p) => p.why === 'timed out').length, nErr = probs.length - nRef - nTo;
  const ph = probs.length === 0 ? '' : '⚠ ' + [nRef > 0 ? `${nRef} refused` : '', nTo > 0 ? `${nTo} timed out` : '', nErr > 0 ? `${nErr} failed` : ''].filter(Boolean).join(' · ');
  f('problems').classList.toggle('hidden', probs.length === 0);
  if (f('problems').textContent !== ph) { f('problems').textContent = ph; f('problems').title = probs.map((p) => `${p.tool}: ${p.why}`).join('\n'); }
  // owner 19.11.2026 "die skills blinken die ganze zeit": drawn again only when the list changed
  const th = toolsHtml(l.tools, esc);
  if (f('tools').innerHTML !== th) f('tools').innerHTML = th;
  const html = l.text.trim() === '' ? `<p class="lane-empty">${running ? 'thinking …' : l.status === 'failed' ? esc(l.error ?? 'no answer') : 'no answer'}</p>` : answerHtml(l.text, esc) + (running ? '<span class="caret"></span>' : '');
  const box = f('answer');
  if (box.innerHTML !== html) box.innerHTML = html;
}

function renderStage($: Dom, esc: Esc, st: CompareRunState): void {
  $('stage-question').classList.remove('hidden');
  $('stage-qtext').textContent = st.question;
  $('stage-mode').textContent = 'Live';
  renderLane($, esc, st.lanes.plain, st.live); renderLane($, esc, st.lanes.plant, st.live);
  for (const l of ['plain', 'plant'] as const) {
    const el = $(`lane-${l}`);
    const g = (k: string) => el.querySelector<HTMLElement>(`[data-f="${k}"]`)!;
    const inp = inputsHtml(st, l, esc);
    g('inputs').classList.toggle('hidden', inp === undefined);
    if (inp !== undefined) { if (g('inputs-sum').textContent !== inp.summary) g('inputs-sum').textContent = inp.summary; if (g('inputs-body').innerHTML !== inp.body) g('inputs-body').innerHTML = inp.body; }
    const ch = st.claims?.[l] !== undefined ? claimsHtml(st.claims[l], esc) : st.claimsNote !== undefined ? `<div class="claims-head">${esc(st.claimsNote)}</div>` : '';
    g('claims').classList.toggle('hidden', ch === '');
    if (g('claims').innerHTML !== ch) g('claims').innerHTML = ch;
  }
  const vh = verdictHtml(st, esc);
  $('stage-verdict').classList.toggle('hidden', vh === '');
  if ($('stage-verdict').innerHTML !== vh) $('stage-verdict').innerHTML = vh;
  const look = $('stage-look');
  look.classList.toggle('hidden', st.check.length === 0);
  look.innerHTML = st.check.length === 0 ? '' : `<h3>What to look for</h3><ul>${st.check.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
  const running = st.live && Object.values(st.lanes).some((l) => !['done', 'failed', 'stopped'].includes(l.status));
  $('stage-run').classList.toggle('hidden', running);
  $('stage-stop').classList.toggle('hidden', !running);
  $('compare-stage').classList.toggle('live', running);
  // once a run is shown the lanes take the screen: the title and the questions shrink to one line
  $('compare-stage').classList.add('ran');
}

// owner 24.11.2026 („bei einer neuen frage sollte das chat window leer werden“): a new question empties both sides — answer, tool calls,
// problems, what each side was given, the evaluation — until its own run fills them
function clearStage($: Dom): void {
  for (const l of ['plain', 'plant'] as const) {
    const el = $(`lane-${l}`);
    const g = (k: string) => el.querySelector<HTMLElement>(`[data-f="${k}"]`)!;
    el.classList.remove('running', 'done');
    g('status').textContent = ''; g('status').className = 'lane-status'; g('status').title = '';
    g('tools').innerHTML = ''; g('tools').dataset['n'] = '';
    g('problems').textContent = ''; g('problems').classList.add('hidden');
    g('answer').innerHTML = '<p class="lane-empty">The answer appears here, live.</p>';
    g('inputs').classList.add('hidden'); g('inputs-body').innerHTML = ''; g('inputs-sum').textContent = '';
    g('claims').innerHTML = ''; g('claims').classList.add('hidden');
  }
  $('stage-verdict').innerHTML = ''; $('stage-verdict').classList.add('hidden');
  $('stage-look').innerHTML = ''; $('stage-look').classList.add('hidden');
  $('stage-prep').classList.add('hidden'); $('stage-prep').innerHTML = ''; delete $('stage-prep').dataset['sum'];
  // the root cause of "nichts kommt" (owner 24.11.2026, 8D then the morning report): the stage stayed "ran", and in "ran" the preparation
  // list is hidden — the second question's ~100 s of preparation showed nothing but the first question's answers
  $('compare-stage').classList.remove('ran', 'live');
}

/** the preparation list of a run, read from the app and drawn step by step */
async function paintPrep(api: ExplorerApi, box: HTMLElement, esc: Esc): Promise<void> {
  const sec = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const p = await api.compareProgress?.().catch(() => undefined);
  if (p === undefined) return;
  const total = (p.done ? p.steps.reduce((a, x) => a + x.ms, 0) : Date.now() - p.startedAt);
  // once the sessions run: one quiet line instead of the list
  if (p.done) box.dataset['sum'] = `Prepared in ${sec(total)}` + p.steps.filter((x) => x.detail).map((x) => ` · ${x.detail}`).join('');
  box.innerHTML = p.steps.map((x) => `<li class="${x.running ? 'run' : 'ok'}"><span class="pi">${x.running ? '' : '✓'}</span>${esc(x.text)}${x.detail ? ` <span class="pd">· ${esc(x.detail)}</span>` : ''} <span class="pt">${sec(x.ms)}</span></li>`).join('')
    + (p.done ? '' : `<li class="tot">Preparing for ${sec(total)} — the two sessions start right after</li>`);
}

// the page has no clipboard permission: the text is selected and copied as a person would (as the other copy buttons do)
function copyText(text: string): boolean {
  const span = document.createElement('span');
  span.textContent = text; span.style.position = 'fixed'; span.style.left = '-9999px'; span.style.whiteSpace = 'pre';
  document.body.appendChild(span);
  const r = document.createRange(); r.selectNodeContents(span);
  const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  sel?.removeAllRanges(); span.remove();
  if (!ok && navigator.clipboard) void navigator.clipboard.writeText(text).catch(() => undefined);
  return ok;
}

// Claude's calls to the plant tools (Claude Desktop or any client), live; the ones since the last copy are marked
async function showFeed(api: ExplorerApi, $: Dom, esc: Esc, copiedAt: number): Promise<void> {
  const st = await api.mcpStatus();
  const calls = [...st.calls].sort((a, b) => b.at - a.at).slice(0, 14);
  const html = calls.length === 0 ? '<p class="stage-hint">No call yet — they appear here the moment Claude asks the plant.</p>'
    : calls.map((c) => `<div class="feed-row${c.at >= copiedAt && copiedAt > 0 ? ' new' : ''}"><time>${esc(new Date(c.at).toLocaleTimeString('en-GB'))}</time><b>${esc(c.tool)}</b><span>${esc(Object.values(c.args).filter((v) => typeof v === 'string' || typeof v === 'number').join(' · ').slice(0, 120))}</span></div>`).join('')
      + (st.contextOn ? '' : '<p class="stage-hint off">Plant context is OFF — the tools answer that it is switched off.</p>');
  if ($('stage-feed').innerHTML !== html) $('stage-feed').innerHTML = html;
}

/** the stage's blockers: what the chosen way needs and the readiness checks that fail for it */
function paintBlockers($: Dom, esc: Esc, ready: Check[], mode: Mode): void {
  const need = mode === 'live' ? ['claude', 'mcp', 'model', 'broker'] : ['mcp', 'model', 'broker'];
  const bad = ready.filter((c) => !c.ok && need.includes(c.id));
  const warn = mode === 'live' ? ready.filter((c) => !c.ok && c.id === 'python') : [];
  const html = bad.length + warn.length === 0 ? '' : [...bad.map((c) => `<p class="bad">✗ ${esc(c.text)} — ${esc(c.fix ?? '')}</p>`), ...warn.map((c) => `<p class="warn">⚠ ${esc(c.text)} — ${esc(c.fix ?? '')}</p>`)].join('') + '<p><a href="#" data-goto="readiness">Open Readiness →</a></p>';
  $('stage-blockers').classList.toggle('hidden', html === '');
  if ($('stage-blockers').innerHTML !== html) $('stage-blockers').innerHTML = html;
}

/** the Readiness tab: its list and its tab mark (the stage's blockers are drawn by the caller) */
function paintReadiness($: Dom, esc: Esc, ready: Check[]): void {
  $('readiness').innerHTML = ready.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}"><b>${c.ok ? '✓' : '✗'}</b> ${esc(c.text)}${c.ok || !c.fix ? '' : `<span class="fix">${esc(c.fix)}</span>`}</li>`).join('');
  const tab = document.querySelector<HTMLButtonElement>('#mcp-subtabs button[data-sub="readiness"]')!;
  tab.classList.toggle('warn', ready.some((c) => !c.ok));
}

// the buttons of the Readiness tab and the link in the stage's blockers
function wireReadiness($: Dom, api: ExplorerApi, checkReady: () => Promise<void>): void {
  $('rd-recheck').addEventListener('click', () => { void checkReady(); });
  document.querySelector<HTMLButtonElement>('#mcp-subtabs button[data-sub="readiness"]')!.addEventListener('click', () => { void checkReady(); });
  $('rd-install').addEventListener('click', () => { void api.claudeInstall().then((r) => { $('rd-msg').textContent = r.ok ? 'The installer opened in its own window — sign in there with your Claude account, then press "Check again".' : r.message; }); });
  $('rd-signin').addEventListener('click', () => { void api.claudeSignIn().then((r) => { $('rd-msg').textContent = r.ok ? 'A window opened with Claude Code — sign in with your Claude account, close it, then press "Check again".' : r.message; }); });
  $('rd-desktop').addEventListener('click', () => { void api.claudeDesktopSetup().then((r) => { $('rd-msg').textContent = r.ok ? 'Claude Desktop opened the extension — confirm "Install" there.' : r.message; }); });
  $('stage-blockers').addEventListener('click', (e) => { const a = (e.target as HTMLElement).closest('a[data-goto]'); if (a) { e.preventDefault(); document.querySelector<HTMLButtonElement>('#mcp-subtabs button[data-sub="readiness"]')!.click(); } });
}

// the Claude Code buttons of the Compare tab; the sign-in and install answers need no state of the stage
function wireClaudeButtons($: Dom, api: ExplorerApi, checkClaude: () => Promise<void>): void {
  $('cc-recheck').addEventListener('click', () => { void checkClaude(); });
  $('cc-signin').addEventListener('click', () => {
    void api.claudeSignIn().then((r) => { $('cc-state').textContent = r.ok ? 'A window opened with Claude Code — type /login if it does not ask by itself, sign in with your Claude account in the browser, close the window, then press "Check again".' : r.message; });
  });
  $('claude-desktop-setup').addEventListener('click', () => {
    void api.claudeDesktopSetup().then((r) => { $('claude-desktop-setup-msg').textContent = r.ok ? 'Claude Desktop opened the extension — confirm "Install" there, then start a new chat.' : r.message; });
  });
  $('cc-install').addEventListener('click', () => {
    void api.claudeInstall().then((r) => { $('cc-state').textContent = r.ok ? 'The installer opened in its own window — sign in with your Claude account there, then press "Check again".' : r.message; });
  });
}

// the sub-tabs of the MCP view; the Compare tab opening calls `opened`
function wireSubtabs(opened: () => void): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#mcp-subtabs button')) {
    b.addEventListener('click', () => {
      for (const x of document.querySelectorAll<HTMLButtonElement>('#mcp-subtabs button')) x.classList.toggle('on', x === b);
      for (const v of document.querySelectorAll<HTMLElement>('#view-mcp .sub')) v.classList.toggle('on', v.id === `mcp-${b.dataset['sub']}`);
      if (b.dataset['sub'] === 'compare') opened();
    });
  }
}

// the drop-down (one question per Claude for Manufacturing skill), the whole question below it and the question buttons
function paintQuestions($: Dom, esc: Esc, qs: Q[], picked: string): string {
  const sel = $<HTMLSelectElement>('stage-qselect');
  const keep = sel.value;
  const opts = qs.map((q, i) => `<option value="${i}">${esc(q.skill ?? q.id)} — ${esc(q.en.length > 95 ? q.en.slice(0, 94) + '…' : q.en)}</option>`).join('');
  if (sel.innerHTML !== opts) { sel.innerHTML = opts; if (keep !== '' && Number(keep) < qs.length) sel.value = keep; }
  if (qs.length > 0) { picked = qs[Number(sel.value || 0)]?.en ?? ''; $('stage-qfull').textContent = picked; sel.title = picked; }
  const html = qs.length === 0 ? '<p class="stage-hint">Load a model and connect to the broker: the questions name an order, a lot and a machine it holds.</p>'
    : qs.map((q, i) => `<button type="button" data-q="${i}" class="${q.en === picked ? 'on' : ''}">${esc(q.en)}</button>`).join('');
  if ($('stage-questions').innerHTML !== html) $('stage-questions').innerHTML = html;
  return picked;
}

function paintEdition($: Dom, esc: Esc, e: { name: string; until?: string } | undefined): void {
  for (const id of ['edition', 'stage-edition']) {
    $(id).classList.toggle('hidden', e === undefined);
    $(id).innerHTML = e === undefined ? '' : `<b>★ ${esc(e.name)}</b>${e.until ? `<span>until ${esc(new Date(e.until + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}</span>` : ''}`;
  }
}

// owner 21.11.2026 („present geht gar nicht“): the page's fullscreen request was refused (every permission is denied) — the window goes
// to full screen through the app, and the stage fills it; Esc or the button again ends it
function wirePresent($: Dom, api: ExplorerApi): void {
  const present = async (on?: boolean) => {
    const r = await api.present?.(on).catch(() => undefined);
    const isOn = r?.on ?? false;
    document.body.classList.toggle('presenting', isOn);
    $('stage-full').textContent = isOn ? 'End ✕' : 'Present ⛶';
  };
  $('stage-full').addEventListener('click', () => { void present(!document.body.classList.contains('presenting')); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('presenting')) void present(false); });
}

function wireLaneCopy($: Dom, msg: (t: string, err?: boolean) => void, state: () => CompareRunState | undefined): void {
  for (const lane of ['plain', 'plant'] as const) {
    $(`lane-${lane}`).querySelector<HTMLElement>('[data-f="copy"]')!.addEventListener('click', () => {
      const t = state()?.lanes[lane].text ?? '';
      msg(t.trim() === '' ? 'Nothing to copy yet.' : copyText(t) ? `Copied the ${lane === 'plain' ? 'left' : 'right'} answer.` : 'Select the answer and copy it.', t.trim() === '');
    });
  }
}

function paintClaude($: Dom, c: { found: boolean; path?: string; message?: string }): void {
  $('cc-install').classList.toggle('hidden', c.found);
  $('cc-signin').classList.toggle('hidden', !c.found);
  $('cc-state').textContent = c.found ? `✓ Claude Code found (${c.path}) — Compare can run its two sessions.` : (c.message ?? '');
  $('cc-state').classList.toggle('bad', !c.found);
}

// the question drop-down, the question buttons and the free text: which question is picked
function wirePicking($: Dom, questions: () => Q[], setPicked: (q: string) => void, clearRun: () => void): void {
  $('stage-qselect').addEventListener('change', () => {
    const picked = questions()[Number(($('stage-qselect') as HTMLSelectElement).value)]?.en ?? '';
    setPicked(picked);
    $('stage-qfull').textContent = picked; ($('stage-qselect') as HTMLSelectElement).title = picked;
    ($('stage-ask') as HTMLInputElement).value = '';
    clearRun();   // a run in progress keeps its sides until it ends or is stopped
  });
  $('stage-ask').addEventListener('input', () => { if (($('stage-ask') as HTMLInputElement).value.trim() !== '') { setPicked(''); for (const b of $('stage-questions').querySelectorAll('button')) b.classList.remove('on'); } });
  $('stage-questions').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-q]');
    if (!b) return;
    setPicked(questions()[Number(b.dataset['q'])]?.en ?? '');
    ($('stage-ask') as HTMLInputElement).value = '';
    for (const x of $('stage-questions').querySelectorAll('button')) x.classList.toggle('on', x === b);
  });
}

// the copy buttons: the question to ask is the typed one, else the picked one; step 1 and 2 switch the plant context first
function wireQuestionCopy($: Dom, api: ExplorerApi, msg: (t: string, err?: boolean) => void, showContext: (on: boolean) => void, question: () => string, mode: () => Mode, copied: () => void): void {
  const copyQuestion = (then: string): void => {
    const q = question();
    if (q === '') { msg('Pick a question or type one.', true); return; }
    copied();
    msg(copyText(q) ? `Copied — ${then}` : 'Select the question and copy it.', false);
  };
  $('stage-copy').addEventListener('click', () => copyQuestion('paste it into both chats in Claude Desktop.'));
  $('stage-qcopy').addEventListener('click', () => copyQuestion(mode() === 'live' ? 'paste it where you like — Run both asks it live here.' : mode() === 'desktop-two' ? 'paste it into both chats in Claude Desktop.' : 'paste it into Claude Desktop.'));
  // one after the other: the Explorer switches the plant context for the step, then copies the question
  $('stage-step1').addEventListener('click', () => { void api.setClaudeContext(false).then((s) => { showContext(s.contextOn); copyQuestion('plant context OFF — paste it into a new chat in Claude Desktop.'); }); });
  $('stage-step2').addEventListener('click', () => { void api.setClaudeContext(true).then((s) => { showContext(s.contextOn); copyQuestion('plant context ON — paste it into another new chat in Claude Desktop.'); }); });
}

function paintMode($: Dom, m: Mode): void {
  const s = $('compare-stage');
  for (const k of ['desktop-two', 'desktop-seq', 'live']) s.classList.toggle(`mode-${k}`, k === m);
  for (const b of $('stage-modes').querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset['mode'] === m);
}

/** whether both answers have ended (done, failed or stopped) */
const bothEnded = (st: CompareRunState): boolean => Object.values(st.lanes).every((l) => ['done', 'failed', 'stopped'].includes(l.status));

// the preparation list starts with its first line while the run button waits
function beginPrep($: Dom): { run0: HTMLButtonElement; box: HTMLElement } {
  const run0 = $('stage-run') as HTMLButtonElement;
  run0.disabled = true;
  const box = $('stage-prep');
  box.classList.remove('hidden'); delete box.dataset['sum']; box.innerHTML = '<li class="run">Starting …</li>';
  return { run0, box };
}

/** wires up the compare stage: the two answer lanes (plain vs. plant model) and their live state, the question list, the edition
 *  and the connection. It returns the hooks the rest of the renderer calls when those change, so the stage never reads them itself. */
export function initStage(api: ExplorerApi, $: Dom, esc: Esc, showContext: (on: boolean) => void = () => undefined): { questions(qs: Q[]): void; edition(e: { name: string; until?: string } | undefined): void; connection(key: string): void } {
  let qs: Q[] = [];
  let picked = '';
  // 0.2.21 (owner 18.11.2026: "wir verwenden claude desktop … zwei fenster oder hintereinander"; "live ist nur mit claude code"): the way
  let mode: Mode = 'desktop-two';
  let copiedAt = 0;
  let feed: ReturnType<typeof setInterval> | undefined;
  let polling: ReturnType<typeof setInterval> | undefined;
  let endedAt = 0;
  // 0.2.21 (owner 19.11.2026: "ein copy button in beiden fenstern für den inhalt"): the lane's answer as text
  let lastState: CompareRunState | undefined;
  let claudeFound = true;
  let ready: Check[] = [];
  const msg = (t: string, err = false) => { $('stage-msg').textContent = t; $('stage-msg').classList.toggle('err', err); };
  const render = (st: CompareRunState): void => { lastState = st; renderStage($, esc, st); };
  const clearLanes = (): void => { lastState = undefined; clearStage($); };
  // the preparation line is read again when the answer check stops waiting for the record (it may have come after the answers)
  let repaintPrep: (() => Promise<void>) | undefined;
  let wasChecking = false;
  async function poll(): Promise<void> {
    const st = await api.compareState();
    if (st === undefined) return;
    render(st);
    if (wasChecking && st.checking !== true) void repaintPrep?.();
    wasChecking = st.checking === true;
    // rc8: the claim check comes after both answers — polled until it is there (at most two minutes after the end). While the record is
    // asked again (checking) the page waits as long as the app does: the app ends checking on every path, and UNS-as-Code may take up to
    // 125 s per ask (QA review 0.3.1: the page stopped asking after 120 s and kept "asking UNS-as-Code for it again" for good, while the
    // app had long said that no record came)
    const ended = bothEnded(st);
    if (ended && endedAt === 0) endedAt = Date.now();
    const waitClaims = waitForCheck(st, endedAt, Date.now());
    if (ended && !waitClaims && polling !== undefined) { clearInterval(polling); polling = undefined; }
  }
  async function run(): Promise<void> {
    const q = ($('stage-ask') as HTMLInputElement).value.trim() || picked;
    if (q === '') { msg('Pick a question or type one.', true); return; }
    msg('');
    if (polling === undefined) clearLanes();
    // owner 21.11.2026: „nach run both passiert lange nichts … undurchsichtig“ — the preparation shown step by step while it runs
    const { run0, box } = beginPrep($);
    const paint = () => paintPrep(api, box, esc);
    repaintPrep = paint;
    const tick = setInterval(() => { void paint(); }, 400);
    let r: Awaited<ReturnType<typeof api.compareStart>>;
    try { r = await api.compareStart(q); } finally { clearInterval(tick); run0.disabled = false; await paint(); }
    if (!r.ok) { msg(r.message, true); box.classList.add('hidden'); return; }
    endedAt = 0;
    await poll();
    if (polling === undefined) polling = setInterval(() => { void poll(); }, 250);
  }
  const question = (): string => ($('stage-ask') as HTMLInputElement).value.trim() || picked;
  wireQuestionCopy($, api, msg, showContext, question, () => mode, () => { copiedAt = Date.now(); });
  const blockers = () => paintBlockers($, esc, ready, mode);
  function setMode(m: Mode): void {
    mode = m;
    paintMode($, m);
    blockers();
    if (feed !== undefined) { clearInterval(feed); feed = undefined; }
    if (m !== 'live') { void showFeed(api, $, esc, copiedAt); feed = setInterval(() => { void showFeed(api, $, esc, copiedAt); }, 1000); msg(''); }
    else if (!claudeFound) msg('Live side by side needs Claude Code on this computer. Set-up → "Install Claude Code…" installs it in one click; Claude Desktop alone works with the two other ways.', true);
    else msg('');
  }
  wireLaneCopy($, msg, () => lastState);
  // 0.2.21 (owner 19.11.2026: "python vorher prüfen" · "ein separaten reiter readiness"): the checks, the tab marked, the stage's blockers
  async function checkReady(): Promise<void> {
    ready = (await api.readiness()).checks;
    paintReadiness($, esc, ready);
    blockers();
  }
  wireReadiness($, api, checkReady);
  void checkReady();
  setInterval(() => { void checkReady(); }, 15000);
  $('stage-modes').addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]'); if (b) setMode(b.dataset['mode'] as Mode); });
  setMode('desktop-two');
  $('stage-run').addEventListener('click', () => { void run(); });
  $('stage-ask').addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') void run(); });
  $('stage-stop').addEventListener('click', () => { void api.compareStop().then(poll); });
  wirePresent($, api);
  wirePicking($, () => qs, (v) => { picked = v; }, () => { if (polling === undefined) clearLanes(); });
  // the Compare tab opened: the run of this session; without Claude Code it says how to get it
  wireSubtabs(() => { void api.compareState().then((st) => { if (st !== undefined) return poll(); setMode(mode); return undefined; }); });
  const checkClaude = () => api.claudeCode().then((c) => {
    const first = claudeFound === true && c.found && $('compare-stage').classList.contains('mode-desktop-two') && copiedAt === 0;
    claudeFound = c.found;
    paintClaude($, c);
    // live first when Claude Code is there (owner 19.11.2026: "live zuerst"); Claude Desktop otherwise
    if (first) setMode('live');
  });
  void checkClaude();
  wireClaudeButtons($, api, checkClaude);
  // The readiness checks are read at start-up and every 15 s; a changed connection or model is shown at once, so they are read again
  // whenever the connection key changes.
  let readyKey = '';
  return {
    connection(key: string) { if (key !== readyKey) { readyKey = key; void checkReady(); } },
    questions(next: Q[]) { qs = next; picked = paintQuestions($, esc, qs, picked); },
    edition(e) { paintEdition($, esc, e); },
  };
}

// The MCP server of the UNS-as-Code context (feat/mcp; 0.2.19 (18.11.2026): moved here from apps/mcp, shared by apps/mcp and the desktop app): the eight reading tools of @uns-explorer/mcp (0.7.2-j: record_history, order_context; 0.2.19 F7: model_sources) plus
// context_block (8D D2–D4 bundle).
// Every tool is read only (annotations readOnlyHint, no side effects); the answer is the tool's Answer as JSON — result, claims (file +
// ISA-95 relation + basis), unknown (question + reason), model.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Answer, UnsContext } from '@uns-explorer/mcp';
import { recordPage, withLoading } from './tools.ts';

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const out = (a: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(a, null, 1) }] });
const time = z.union([z.number(), z.string()]).optional().describe('ms since epoch or an ISO time');
const ms = (v: number | string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const n = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(n)) throw new Error(`not a time: ${String(v)}`);
  return n;
};

// 0.2.19 F5 (18.11.2026): a record tool first loads what its answer needs (ctx.fill), then answers; the fill's unknowns (a source read only
// in part, the newest, or not at all) join the answer's own
const fill = async (ctx: UnsContext, tool: string, args: Record<string, unknown>): Promise<Answer<unknown>['unknown']> => (ctx.fill ? await ctx.fill(tool, args) : []);
// 0.2.21 F9: a source still loading after the fill → no records and no counts (withLoading)
const withFill = withLoading;

// 0.2.19 (18.11.2026): the answer of every tool while no model is loaded (the desktop app's host) — never an error, never invented data
export const NO_MODEL = 'no model loaded in the Explorer — open the app and load a model';
const noModel = (tool: string) => ({ claims: [], unknown: [{ question: tool, reason: NO_MODEL }], model: null });
// 0.2.19 (18.11.2026, owner: "an/aus — vom user wählbar"): the plant context switched off in the app — every tool answers this, whatever
// model is loaded; the tools stay listed and the call is still logged, so Claude needs no reconnect when it is switched on again
export const CONTEXT_OFF = 'the plant context for Claude is switched off in the UNS-as-Code Explorer';
const contextOff = (tool: string) => ({ claims: [], unknown: [{ question: tool, reason: CONTEXT_OFF }], model: null });
/** what the context function answers at each call: the context, undefined (no model loaded) or 'off' (switched off in the app) */
export type ContextAt = () => UnsContext | undefined | 'off';
export interface ServerOptions {
  /** 0.2.19 (18.11.2026): told every tool call before it runs (tool name, arguments as given) — the app's call log */
  onCall?: (tool: string, args: Record<string, unknown>) => void;
  /** 0.2.21 (owner 18.11.2026: "wir verwenden claude desktop … der explorer muss die skills automatisch installieren"): the working rules of
   *  the unsac-context skill, appended to the instructions every client gets — Claude Desktop then needs no separate skill */
  guide?: string;
}

/** ctx: the context, or (0.2.19, 18.11.2026) a function asked at each call — undefined = no model loaded (every tool answers NO_MODEL),
 *  'off' = the plant context switched off (every tool answers CONTEXT_OFF) */
export function createServer(context: UnsContext | ContextAt, version: string, opts: ServerOptions = {}): McpServer {
  const get = typeof context === 'function' ? context : () => context;
  type Out = ReturnType<typeof out>;
  const run = async (tool: string, args: Record<string, unknown>, f: (ctx: UnsContext) => Out | Promise<Out>): Promise<Out> => {
    opts.onCall?.(tool, args);
    const ctx = get();
    return ctx === undefined ? out(noModel(tool)) : ctx === 'off' ? out(contextOff(tool)) : f(ctx);
  };
  const server = new McpServer({ name: 'uns-as-code-explorer', version }, {
    instructions: 'Read-only ISA-95 context of a plant from its UNS-as-Code model and broker. Every answer lists claims (the model file and the ISA-95 relation it rests on, '
      + 'basis edge|relationship|target|resolved|value|model, stage plan|actual) and unknown (what the model cannot answer, with the reason). '
      + 'basis "value" is NOT a relation of the model. Never present an unknown as fact. '
      // 0.2.20 A2 (measured 18.11.2026: one skill per run — when another skill runs, these tools were not used): for every client and skill
      // own 8D runs 21.11.2026: the plant lane asked order_context and never work_record — the context layer was not used at all
      + 'For an 8D or root cause of an order, an NCR of an inspection lot, a lot trace, a machine breakdown, a morning report or machine names: '
      + 'call work_record FIRST (spec 8d-order / ncr-lot / lot-trace / breakdown / morning / names) — it is the case\'s context, every object '
      + 'tied to the anchor through the model with its ISA-95 type and path; read its head, then the types you need with type; order_context, '
      + 'window_query, active_limits and machine_signals add figures, limits and signals to it. '
      + 'For any skill or task: BEFORE joining plant exports (CSV, spreadsheets) or records by machine name, order or lot, use these tools — '
      + 'resolve_name for a machine name from any system (systems name the same machine differently), order_context for an order (plan, '
      + 'actual machines, lots, inspection lots), follow for any record key (e.g. a lot), and model_sources / get_element for what the plant '
      + 'has. Do not match names by guessing. In the answer, name the model file and the ISA-95 relation of each join; what stays unknown is '
      + 'stated as unknown. The tools only read: nothing is written to the plant, its systems or the model.'
      + (opts.guide ? '\n\nWORKING RULES (the unsac-context skill, carried by this server):\n\n' + opts.guide : ''),
  });
  server.registerTool('resolve_name', {
    title: 'Resolve a machine name', description: 'A name from any system (ERP machine ref, alias, OPC UA name, code, id) → the instance and its element_id, with the mapping file. Use it before joining exports or records by machine name: systems name the same machine differently.',
    inputSchema: { name: z.string().min(1) }, annotations: RO,
  }, async (args) => run('resolve_name', args, async (ctx) => { const { name } = args; return out(ctx.resolveName(name)); }));
  server.registerTool('get_element', {
    title: 'Get a plant element', description: 'An instance by name or element_id: class, equipmentLevel, partOf chain to the root, instance file.',
    inputSchema: { element: z.string().min(1).describe('element_id or any name of it') }, annotations: RO,
  }, async (args) => run('get_element', args, async (ctx) => { const { element } = args; return out(ctx.getElement(element)); }));
  server.registerTool('joined_records', {
    title: 'Records joined to a machine', description: 'The business records (segment responses, job orders, inspection lots, …) that name the machine, grouped by profile, in a time window; each with how it joins (edge or resolved) and the contract triple.',
    inputSchema: { element: z.string().min(1), from: time, to: time, profile: z.string().optional().describe('profileId, e.g. SMProfile-SegmentResponse'), limit: z.number().int().min(1).max(200).optional() }, annotations: RO,
  }, async (args) => run('joined_records', args, async (ctx) => { const { element, from, to, profile, limit } = args;
    const o: Parameters<UnsContext['joinedRecords']>[1] = {};
    const f = ms(from), t = ms(to);
    if (f !== undefined) o.from = f;
    if (t !== undefined) o.to = t;
    if (profile !== undefined) o.profileId = profile;
    if (limit !== undefined) o.limit = limit;
    // F14: the window's start goes to the fill — the sources read from then on
    const f2 = await fill(ctx, 'joinedRecords', { element, ...(f !== undefined ? { from: f } : {}) });
    return out(withFill(await ctx.joinedRecords(element, { ...o, inSteps: true }), f2));
  }));
  server.registerTool('follow', {
    title: 'Follow a record', description: 'From one record along its links (both directions): each step with relation, basis (edge/relationship/target declared by the model; value = found by value only, NOT a model relation) and direction. Use it before joining records by a key (a lot, a job order, an inspection lot) across systems or exports.',
    // 0.2.19 F7: sourceId optional — without it the record is found by its key (several candidates: an unknown naming them)
    inputSchema: { sourceId: z.string().optional().describe('the source of the record; omit it (or "") to find the record by its key'), id: z.string().min(1), depth: z.number().int().min(0).max(5).optional() }, annotations: RO,
  }, async (args) => run('follow', args, async (ctx) => { const { sourceId, id, depth } = args; const sid = sourceId ?? ''; const f = await fill(ctx, 'follow', { sourceId: sid, id }); return out(withFill(ctx.followAsync !== undefined ? await ctx.followAsync(sid, id, depth ?? 1) : ctx.follow(sid, id, depth ?? 1), f)); }));
  // 0.2.21 F15 (owner 19.11.2026, list "vor dem nächsten Lauf"): the plan against the routing; the machine's signals by its model id
  server.registerTool('plan_check', {
    title: 'Plan against routing', description: 'For one production order: each plan record (segment requirement, job order) with the machine it plans and the equipment class the routing plans, the classes the model ties the machine to, and whether they fit (fits / unknown — a mismatch only against a declared membership). Run it for every 8D: a plan the model contradicts is a finding.',
    inputSchema: { order: z.string().min(1) }, annotations: RO,
  }, async (args) => run('plan_check', args, async (ctx) => { const f = await fill(ctx, 'orderContext', { order: args.order }); return out(withFill(ctx.planCheck!(args.order), f)); }));
  server.registerTool('machine_signals', {
    title: 'Signals of a machine', description: 'The signals of one machine on the broker, found by its model id (any system name works): state, program, tool, … with value, time and topic; match narrows by attribute name (e.g. "Status", "Prog", "Tool"); at = the value held at that time (the broker history of the topic). Use it in every breakdown or 8D for the machine at the time the part was made. With from and to: every signal over that window from UNSaC — numeric ones as count/min/max/avg/first/last, states (program, tool, status) as stretches with their times; use the order\'s first and last confirmation as the window; bucketMin (e.g. 15) gives numeric signals in time buckets to line them up with scrap.',
    inputSchema: { element: z.string().min(1), at: time, from: time, to: time, bucketMin: z.number().int().positive().max(1440).optional(), match: z.string().optional() }, annotations: RO,
  }, async (args) => run('machine_signals', args, async (ctx) => { const a = ms(args.at), f = ms(args.from), t = ms(args.to); return out(await ctx.machineSignals!(args.element, { ...(a !== undefined ? { at: a } : {}), ...(f !== undefined ? { from: f } : {}), ...(t !== undefined ? { to: t } : {}), ...(args.bucketMin !== undefined ? { bucketMin: args.bucketMin } : {}), ...(args.match !== undefined ? { match: args.match } : {}) })); }));
  server.registerTool('model_gaps', {
    title: 'Gaps between model and broker', description: 'What the model and the broker disagree on, as the Explorer computes it: devices that send signals the model does not know (one line per device, counted), machines that send nothing, programs without a recipe, machine names the model cannot resolve. Run it FIRST for a morning report, a names question or any plant-wide answer — a device the model lacks is the first finding.',
    inputSchema: {}, annotations: RO,
  }, async (args) => run('model_gaps', args, async (ctx) => out(await ctx.modelGaps!())));
  // 0.2.22 F22 (owner 20.11.2026: robust for every question; window figures summed where the data is — UNSaC 0.7.7, unsac.query.window)
  // 0.2.22 context layer (owner 20.11.: „99% nach ISA-95“): the ISA-95 Work Record UNSaC builds for a use case and its anchor
  server.registerTool('work_record', {
    title: 'Work record of a use case (ISA-95)', description: 'The ISA-95 Work Record that UNSaC builds for one use case (a WorkRecordSpecification: 8d-order, ncr-lot, lot-trace, breakdown, morning, names) and its anchor (an order, an inspection lot, a lot, a machine, the site): every entry is an information object reached from the anchor through the model\'s relations, with its type, key, the path it was reached by (a proven tie) and its data; views carry the window sums and the machines\' signals over the anchor\'s time span. Ask it FIRST for any of these questions; it is the context of the answer. The first answer is the record\'s head: counts per type (class and ISA-95 type) with five keys each, views and notes; then ask the types you need with type (and offset/limit for the next page) to get their entries with data and path. from/to: the window where the spec needs one (breakdown, morning).',
    inputSchema: { spec: z.string().min(1), anchorType: z.string().min(1).describe('a model class: ProductionOrder, InspectionLot, MaterialLot, Machine, Site'), anchor: z.string().min(1).describe('its key or any name the model resolves'), from: z.string().optional(), to: z.string().optional(),
      type: z.string().optional().describe('without: the record\'s counts per type, five keys each, views and notes; with a class or ISA-95 type: those entries with data and path, a page at a time'), offset: z.number().int().min(0).optional(), limit: z.number().int().positive().max(500).optional() }, annotations: RO,
  }, async (args) => run('work_record', args, async (ctx) => {
    const a = await ctx.workRecord!({ spec: args.spec, anchor: { type: args.anchorType, id: args.anchor }, ...(args.from !== undefined ? { from: args.from } : {}), ...(args.to !== undefined ? { to: args.to } : {}) });
    // the record a page at a time (own 8D run 21.11.: 2.8 MB in one answer were saved, never read)
    return out(a.result === undefined ? a : { ...a, result: recordPage(a.result, { ...(args.type !== undefined ? { type: args.type } : {}), ...(args.offset !== undefined ? { offset: args.offset } : {}), ...(args.limit !== undefined ? { limit: args.limit } : {}) }) });
  }));
  server.registerTool('window_query', {
    title: 'Figures over a time window', description: 'Sums and counts of one record class over a time window, computed by UNSaC where the data is (never from raw records here): class = the model class (e.g. BdeConfirmation), from/to = ISO times, sum = numeric attributes of the class, groupBy = attributes or "@day:<time attribute>" / "@hour:<time attribute>" (buckets in the site\'s time zone), where = attribute filters, limit = page size. A large answer comes in pages: the reply has groupsTotal and next — call again with only cursor = next for the next page. Use it for EVERY figure over a period: morning report, output per shift or day, scrap, trend. The reply names the time attribute, the zone, how many records were scanned and whether it is complete; a rejection says why.',
    inputSchema: { cursor: z.string().optional(), class: z.string().optional(), from: z.string().optional(), to: z.string().optional(), time: z.string().optional(), sum: z.array(z.string()).optional(), count: z.boolean().optional(), groupBy: z.array(z.string()).optional(), where: z.record(z.string(), z.unknown()).optional(), limit: z.number().int().positive().max(5000).optional() }, annotations: RO,
  }, async (args) => run('window_query', args, async (ctx) => out(await ctx.windowQuery!(Object.fromEntries(Object.entries(args).filter(([, v]) => v !== undefined))))));
  server.registerTool('active_limits', {
    title: 'Limits of a machine', description: 'The recipe (part × machine class) and the machine settings with their bands, toleranceSource and capability. With `at`: the recipe and settings versions that were in git at that time (commit and time named) — the moment an edge loaded a version is not recorded.',
    inputSchema: { element: z.string().min(1), article: z.string().optional(), operation: z.string().optional().describe('the operation of the routing (e.g. 10, 20) — where an article has one recipe per operation'), at: time }, annotations: RO,
  }, async (args) => run('active_limits', args, async (ctx) => { const { element, article, operation, at } = args;
    const o: Parameters<UnsContext['activeLimits']>[1] = {};
    if (article !== undefined) o.article = article;
    if (operation !== undefined) o.operation = operation;
    const a = ms(at);
    if (a !== undefined) o.at = a;
    // 0.2.21 F10: at a time — the recipe and settings versions in git then (when the model's history can be read)
    return out(a !== undefined && ctx.limitsAt !== undefined ? await ctx.limitsAt(element, o) : ctx.activeLimits(element, o));
  }));
  server.registerTool('record_history', {
    title: 'History of a record', description: 'How one record was planned and changed over time: every version on the broker (created/updated/deleted, in stream order) with the fields that changed; unchanged re-sends of the daily walk folded (repeats); a changed machine field claims the planned (REQUIRES_*) or actual (ACTUAL_*) machine change.',
    inputSchema: { sourceId: z.string().min(1), id: z.string().min(1) }, annotations: RO,
  }, async (args) => run('record_history', args, async (ctx) => { const { sourceId, id } = args; return out(await ctx.recordHistory(sourceId, id)); }));
  server.registerTool('order_context', {
    title: 'Context of an order (8D D2/D3)', description: 'After work_record (spec 8d-order), which is the case\'s context: one production order in one call: the confirmations with the machine each ran on (actual), the job orders with their planned machine (plan), the material lots of its steps, and its inspection lots — through a model relation, else a value match given apart (basis value, NOT a model relation) with its code-list counts. Use it before joining order data from exports or several systems.',
    inputSchema: { order: z.string().min(1).describe('the production order number') }, annotations: RO,
  }, async (args) => run('order_context', args, async (ctx) => { const { order } = args; const f = await fill(ctx, 'orderContext', { order }); const a = withFill(ctx.orderContextAsync !== undefined ? await ctx.orderContextAsync(order) : ctx.orderContext!(order), f); const cc = ctx.countCheck !== undefined && a.result !== undefined && !('loading' in (a.result as object)) ? await ctx.countCheck(order) : []; return out(cc.length > 0 ? { ...a, unknown: [...a.unknown, ...cc] } : a); }));
  // 0.2.19 F7 (18.11.2026, owner: the git schemas are the source of truth): which sources of the site deliver a profile — from git
  server.registerTool('model_sources', {
    title: 'Sources of a profile', description: 'Which sources of the site deliver a profile (profileId or its label): each with its file, sourceType and the fields it maps — from the model in git. None: an unknown naming the sources folder.',
    inputSchema: { profile: z.string().min(1).describe('a profileId of the model or its label (kgNodeLabel)') }, annotations: RO,
  }, async (args) => run('model_sources', args, async (ctx) => { const { profile } = args; return out(ctx.modelSources!(profile)); }));
  server.registerTool('check_edge', {
    title: 'Check an ISA-95 edge', description: 'Is "<From> <TYPE> <To>" an edge of the contract? conform, alias (the conformant form from aliases / edgeAliases) or not in the contract.',
    inputSchema: { from: z.string().min(1), type: z.string().min(1), to: z.string().min(1) }, annotations: RO,
  }, async (args) => run('check_edge', args, async (ctx) => { const { from, type, to } = args; return out(ctx.checkEdge(from, type, to)); }));
  server.registerTool('context_block', {
    title: 'Context block for 8D D2–D4', description: 'One bundle for a machine and a time window: its name resolution, element, joined records and limits (with the article when given) — claims and unknowns of all parts together.',
    inputSchema: { element: z.string().min(1), from: time, to: time, article: z.string().optional() }, annotations: RO,
  }, async (args) => run('context_block', args, async (ctx) => { const { element, from, to, article } = args;
    const f = ms(from), t = ms(to);
    const filled = await fill(ctx, 'joinedRecords', { element, ...(f !== undefined ? { from: f } : {}) });
    const parts: Record<string, Answer<unknown>> = {
      name: ctx.resolveName(element),
      element: ctx.getElement(element),
      joined: await ctx.joinedRecords(element, { ...(f !== undefined ? { from: f } : {}), ...(t !== undefined ? { to: t } : {}), inSteps: true }),
      limits: t !== undefined && ctx.limitsAt !== undefined ? await ctx.limitsAt(element, { ...(article !== undefined ? { article } : {}), at: t }) : ctx.activeLimits(element, { ...(article !== undefined ? { article } : {}), ...(t !== undefined ? { at: t } : {}) }),
    };
    return out(withLoading({
      result: Object.fromEntries(Object.entries(parts).map(([k, a]) => [k, a.result])) as unknown,
      claims: Object.values(parts).flatMap((a) => a.claims),
      unknown: Object.values(parts).flatMap((a) => a.unknown),
      model: parts['name']!.model,
    }, filled));
  }));
  return server;
}

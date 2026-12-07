import type { Message, TopicNode, TreeOptions, LeafGroup } from './types.ts';

// 0.3.0 memory (demo hub ~285 k topics, the tree ~1 KB per topic): a leaf shares this empty map until it gets a child — never written to
const NO_CHILDREN: Map<string, TopicNode> = new Map();
// Share one frozen empty list between all nodes that hold no message yet. Fewer live objects means less work for the garbage collector's
// marking phase on large trees. The tree gives a node its own list on its first message and is the only writer.
const NO_HISTORY: Message[] = Object.freeze([]) as unknown as Message[];
const NO_RECENT: number[] = Object.freeze([]) as unknown as number[];
// A tree node. It stores a reference to its parent and builds `path` on demand, which avoids keeping one path array per node.
class Node implements TopicNode {
  readonly name: string;
  readonly parent: Node | undefined;
  readonly children: Map<string, TopicNode> = NO_CHILDREN;
  count = 0;
  total = 0;
  declare last?: Message;
  history: Message[] = NO_HISTORY;
  /** Receive times. Most topics hold one message, so a single time is stored as a plain number to avoid allocating an array. The `recent` accessor always returns an array. */
  times: number | number[] = NO_RECENT;
  get recent(): number[] { const t = this.times; return typeof t === 'number' ? [t] : t; }
  set recent(r: number[]) { this.times = r.length === 1 ? r[0]! : r; }
  constructor(name: string, parent: Node | undefined) { this.name = name; this.parent = parent; }
  get path(): readonly string[] {
    let depth = 0;
    for (let n: Node | undefined = this; n.parent !== undefined; n = n.parent) depth++;
    const out = new Array<string>(depth);
    for (let n: Node = this; n.parent !== undefined; n = n.parent) out[--depth] = n.name;
    return out;
  }
}

/**
 * The tree of all topics seen on a broker: each message is inserted along its topic levels, and every node keeps its counts, last message,
 * a short history and recent receive times. Nodes are kept small on purpose, as a hub can hold hundreds of thousands of topics.
 */
export class TopicTree {
  readonly root: TopicNode;
  private readonly separator: string;
  private readonly historySize: number;
  private readonly rateWindowMs: number;
  private readonly keepMessages: boolean;

  constructor(opts: TreeOptions) {
    this.separator = opts.separator;
    this.historySize = opts.historySize ?? 20;
    this.keepMessages = opts.keepMessages ?? true;
    this.rateWindowMs = opts.rateWindowMs ?? 10000;
    this.root = new Node('', undefined);
  }

  insert(msg: Message): TopicNode {
    const levels = msg.topic.split(this.separator);
    let node = this.root;
    for (let i = 0; i < levels.length; i++) {
      node.total += 1;
      const level = levels[i]!;
      let child = node.children.get(level);
      if (!child) {
        // Object.keys({ [level]: 0 })[0] returns V8's internalized copy of the string. This turns the level, which is a slice of the topic
        // string, into a flat string that does not keep the whole topic alive, and the node and the map key then share one string.
        const name = Object.keys({ [level]: 0 })[0]!;
        child = new Node(name, node as Node);
        if (node.children === NO_CHILDREN) (node as { children: Map<string, TopicNode> }).children = new Map();
        node.children.set(name, child);
      }
      node = child;
    }
    node.total += 1;
    node.count += 1;
    if (this.keepMessages) {
      if (!node.last || msg.receivedAt >= node.last.receivedAt) node.last = msg;
      this.insertHistory(node, msg);
    }
    this.insertRecent(node, msg.receivedAt);
    return node;
  }

  find(topic: string): TopicNode | undefined {
    let node: TopicNode = this.root;
    for (const level of topic.split(this.separator)) {
      const child = node.children.get(level);
      if (!child) return undefined;
      node = child;
    }
    return node;
  }

  size(): number {
    let n = 0;
    const walk = (node: TopicNode): void => {
      if (node.count > 0) n += 1;
      for (const child of node.children.values()) walk(child);
    };
    walk(this.root);
    return n;
  }

  rate(node: TopicNode, now: number): number {
    let n = 0;
    const walk = (n2: TopicNode): void => {
      const r = n2 instanceof Node ? n2.times : n2.recent;
      if (typeof r === 'number') { if (now - this.rateWindowMs < r && r <= now) n += 1; }
      else for (const t of r) if (now - this.rateWindowMs < t && t <= now) n += 1;
      for (const child of n2.children.values()) walk(child);
    };
    walk(node);
    return n / (this.rateWindowMs / 1000);
  }

  private insertHistory(node: TopicNode, msg: Message): void {
    const h = node.history;
    if (h === NO_HISTORY) { node.history = this.historySize > 0 ? [msg] : []; return; }
    let i = h.length;
    while (i > 0 && h[i - 1]!.receivedAt > msg.receivedAt) i -= 1;
    h.splice(i, 0, msg);
    while (h.length > this.historySize) h.shift();
  }

  private insertRecent(node: TopicNode, t: number): void {
    if (node instanceof Node && node.times === NO_RECENT) { node.times = t; return; }
    const r = node.recent;
    // 0.3.0 memory: a first time as an array of one (a splice into [] reserves room for 17)
    if (r.length === 0) { node.recent = [t]; return; }
    let i = r.length;
    while (i > 0 && r[i - 1]! > t) i -= 1;
    r.splice(i, 0, t);
    const newest = r[r.length - 1]!;
    while (r.length > 0 && r[0]! < newest - this.rateWindowMs) r.shift();
    node.recent = r;
  }
}

export function groupLeaves(node: TopicNode): (TopicNode | LeafGroup)[] {
  if (node.children.size === 0) return [];
  const items: (TopicNode | LeafGroup)[] = [];
  const groups = new Map<string, { base: string; sep: string; members: TopicNode[] }>();
  for (const child of node.children.values()) {
    if (child.children.size === 0) {
      const m = /^(.+?)([#_-]?)(\d+)$/.exec(child.name);
      if (m) {
        const base = m[1]!;
        const sep = m[2]!;
        const key = base + sep;
        let g = groups.get(key);
        if (!g) {
          g = { base, sep, members: [] };
          groups.set(key, g);
        }
        g.members.push(child);
        continue;
      }
    }
    items.push(child);
  }
  for (const g of groups.values()) {
    if (g.members.length >= 2) {
      g.members.sort((a, b) => Number(a.name.match(/(\d+)$/)?.[1] ?? 0) - Number(b.name.match(/(\d+)$/)?.[1] ?? 0));
      items.push({ base: g.base, separator: g.sep, members: g.members });
    } else {
      items.push(g.members[0]!);
    }
  }
  items.sort((a, b) => {
    const ka = a instanceof Object && 'members' in a ? (a as LeafGroup).base + (a as LeafGroup).separator : (a as TopicNode).name;
    const kb = b instanceof Object && 'members' in b ? (b as LeafGroup).base + (b as LeafGroup).separator : (b as TopicNode).name;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  return items;
}

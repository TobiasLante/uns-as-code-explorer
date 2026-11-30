import { groupLeaves } from '@uns-explorer/core';
import type { TopicNode } from '@uns-explorer/core';
import type { Value } from '@uns-explorer/decoder-api';
import type { Session } from '@uns-explorer/session';
import type { TopicRow } from './topics-types.ts';

const round1 = (x: number): number => Math.round(x * 10) / 10;

function inner(v: Value): Value {
  if (v !== null && typeof v === 'object' && !Array.isArray(v) && 'value' in v) {
    return (v as { value: Value }).value;
  }
  return v;
}

export function valueText(v: Value): string {
  const x = inner(v);
  if (typeof x === 'string') return JSON.stringify(x);
  if (typeof x === 'number' || typeof x === 'boolean' || x === null) return String(x);
  const j = JSON.stringify(x);
  return j.length > 40 ? j.slice(0, 40) + '…' : j;
}

export function topicRows(session: Session, sep: string, expanded: ReadonlySet<string>, now: number): TopicRow[] {
  const rows: TopicRow[] = [];
  const pushNode = (n: TopicNode, depth: number): void => {
    const key = n.path.join(sep);
    const row: TopicRow = {
      key,
      label: n.name,
      depth,
      kind: 'node',
      hasChildren: n.children.size > 0,
      expanded: expanded.has(key),
      total: n.total,
      rate: round1(session.tree.rate(n, now)),
    };
    if (n.count > 0) {
      const st = session.topic(key);
      if (st) {
        row.cls = st.classification;
        if (st.last?.ok) row.last = valueText(st.last.value);
        else row.notDecodable = true;
        if (st.changedAt !== undefined && st.previous !== undefined) {
          row.prev = valueText(st.previous);
          row.changedAt = st.changedAt;
        }
      }
    }
    rows.push(row);
    if (row.expanded && row.hasChildren) walk(n, depth + 1);
  };
  const walk = (node: TopicNode, depth: number): void => {
    for (const item of groupLeaves(node)) {
      if ('members' in item) {
        const g = item;
        const key = [...node.path, g.base + g.separator + '×'].join(sep);
        const nums: number[] = [];
        for (const m of g.members) {
          const st = session.topic(m.path.join(sep));
          if (st?.last?.ok) {
            const x = inner(st.last.value);
            if (typeof x === 'number') nums.push(x);
          }
        }
        const row: TopicRow = {
          key,
          label: g.base + g.separator + '×' + g.members.length,
          depth,
          kind: 'group',
          hasChildren: true,
          expanded: expanded.has(key),
          total: g.members.reduce((a, m) => a + m.total, 0),
          rate: round1(g.members.reduce((a, m) => a + session.tree.rate(m, now), 0)),
        };
        if (nums.length > 0) {
          const lo = Math.min(...nums);
          const hi = Math.max(...nums);
          row.last = lo === hi ? String(lo) : lo + ' … ' + hi;
        }
        rows.push(row);
        if (row.expanded) {
          for (const m of g.members) pushNode(m, depth + 1);
        }
      } else {
        pushNode(item, depth);
      }
    }
  };
  walk(session.tree.root, 0);
  return rows;
}

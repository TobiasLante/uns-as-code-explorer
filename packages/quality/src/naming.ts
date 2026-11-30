import type { TopicNode } from '@uns-explorer/core';
import type { NamingFinding } from './naming-types.ts';

const ALLOWED = /^[A-Za-z0-9_\-#:]$/;
const STYLES: [string, RegExp][] = [
  ['camelCase', /^[a-z][a-z0-9]*([A-Z][a-z0-9]*)+$/],
  ['snake_case', /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/],
  ['kebab-case', /^[a-z][a-z0-9]*(-[a-z0-9]+)+$/],
  ['PascalCase', /^[A-Z][a-z0-9]+([A-Z][a-z0-9]*)*$/],
  ['UPPER_SNAKE', /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/],
];

function styleOf(name: string): string | undefined {
  const base = name.replace(/#\d+$/, '');
  for (const [style, re] of STYLES) if (re.test(base)) return style;
  return undefined;
}

export function lintNames(root: TopicNode): NamingFinding[] {
  const out: NamingFinding[] = [];
  const walk = (node: TopicNode): void => {
    if (node.path.length > 0) {
      if (node.name === '') out.push({ kind: 'special-characters', path: [...node.path], names: [''], detail: 'empty level' });
      else {
        const chars = [...new Set([...node.name].filter((c) => !ALLOWED.test(c)))];
        if (chars.length > 0) out.push({ kind: 'special-characters', path: [...node.path], names: [node.name], detail: chars.join('') });
      }
    }
    const leaves = [...node.children.values()].filter((c) => c.children.size === 0).sort((a, b) => (a.name < b.name ? -1 : 1));
    const styled = leaves.filter((c) => styleOf(c.name) !== undefined);
    const styles: string[] = [];
    for (const c of styled) { const s = styleOf(c.name); if (s !== undefined && !styles.includes(s)) styles.push(s); }
    if (styles.length >= 2) out.push({ kind: 'mixed-styles', path: [...node.path], names: styled.map((c) => c.name), detail: styles.join(' + ') });
    const groups = new Map<string, string[]>();
    for (const c of node.children.values()) {
      const k = c.name.toLowerCase();
      const g = groups.get(k);
      if (g) g.push(c.name); else groups.set(k, [c.name]);
    }
    for (const k of [...groups.keys()].sort()) {
      const names = groups.get(k);
      if (names !== undefined && names.length >= 2) out.push({ kind: 'case-duplicates', path: [...node.path], names: [...names].sort(), detail: k });
    }
    for (const c of [...node.children.values()].sort((a, b) => (a.name < b.name ? -1 : 1))) walk(c);
  };
  walk(root);
  return out;
}

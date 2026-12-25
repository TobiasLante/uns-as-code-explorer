import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// The QA rule "deep-nesting" warns above 4 levels of blocks inside one function (the function body counts as the first).
const MAX_DEPTH = 4;

function maxBlockDepth(node: ts.Node, depth = 0): number {
  const here = ts.isBlock(node) || ts.isCaseBlock(node) ? depth + 1 : depth;
  let max = here;
  ts.forEachChild(node, (c) => { max = Math.max(max, maxBlockDepth(c, here)); });
  return max;
}

test('every function of compare.ts stays within the nesting limit', () => {
  const file = new URL('../src/main/compare.ts', import.meta.url);
  const sf = ts.createSourceFile('compare.ts', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: Record<string, number> = {};
  sf.forEachChild((n) => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body) found[n.name.text] = maxBlockDepth(n.body);
  });
  assert.ok(found['systemExports'] !== undefined, 'systemExports exists');
  for (const [name, d] of Object.entries(found)) assert.ok(d <= MAX_DEPTH, `${name} nests ${d} levels deep (max ${MAX_DEPTH})`);
});

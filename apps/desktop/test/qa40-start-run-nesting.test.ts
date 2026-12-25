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

test('the compare run start stays within the nesting limit', () => {
  const file = new URL('../src/main/handlers.ts', import.meta.url);
  const sf = ts.createSourceFile('handlers.ts', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: Record<string, number> = {};
  const walk = (n: ts.Node): void => {
    if (ts.isFunctionDeclaration(n) && n.name && n.body && /^startRun/.test(n.name.text)) found[n.name.text] = maxBlockDepth(n.body);
    ts.forEachChild(n, walk);
  };
  walk(sf);
  assert.ok(found['startRun'] !== undefined, 'startRun exists');
  for (const [name, depth] of Object.entries(found)) assert.ok(depth <= MAX_DEPTH, `${name} nests ${depth} levels deep (max ${MAX_DEPTH})`);
});

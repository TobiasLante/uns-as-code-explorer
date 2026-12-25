import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// applyLine reads one stream-json line of Claude Code. Every message type is a branch of its own; when they all sit in one function the
// branches, loops and inline callbacks stack up and the function cannot be read or changed safely. Each type belongs in a helper.
const MAX_DEPTH = 3;

function depthOf(node: ts.Node, isElseIf = false): number {
  let own = 0;
  if (ts.isIfStatement(node) && !isElseIf) own = 1;
  else if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node) || ts.isTryStatement(node) || ts.isConditionalExpression(node) || ts.isArrowFunction(node)) own = 1;
  let max = 0;
  node.forEachChild((c) => {
    // an "else if" continues the chain at the same level
    const elseIf = ts.isIfStatement(node) && node.elseStatement === c && ts.isIfStatement(c);
    max = Math.max(max, depthOf(c, elseIf));
  });
  return own + max;
}

test('applyLine does not nest deeper than the limit', () => {
  const src = readFileSync(new URL('../src/main/compare-run.ts', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('compare-run.ts', src, ts.ScriptTarget.Latest, true);
  let depth = -1;
  sf.forEachChild((n) => {
    if (ts.isFunctionDeclaration(n) && n.name?.text === 'applyLine' && n.body) depth = depthOf(n.body);
  });
  assert.ok(depth >= 0, 'applyLine not found');
  assert.ok(depth <= MAX_DEPTH, `applyLine nests ${depth} levels deep (limit ${MAX_DEPTH})`);
});

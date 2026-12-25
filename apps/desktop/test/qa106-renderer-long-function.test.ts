// QA #106: the start of the renderer was one anonymous async function of over 120 lines. No function in renderer.ts may be that long:
// the start is split into named steps, each readable on its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const MAX_LINES = 100;

test('no function in renderer.ts is longer than the limit', () => {
  const file = join(import.meta.dirname, '..', 'src', 'renderer', 'renderer.ts');
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const tooLong: string[] = [];
  const visit = (n: ts.Node): void => {
    if ((ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n)) && n.body !== undefined) {
      const a = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line, b = sf.getLineAndCharacterOfPosition(n.getEnd()).line;
      if (b - a + 1 > MAX_LINES) tooLong.push(`line ${a + 1}: ${b - a + 1} lines`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  assert.deepEqual(tooLong, []);
});

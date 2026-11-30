// 0.2.24 (QA rc5 nightly 26.11.2026, review): the answers named internal files ("export-notes.txt", "work-record-notes.txt",
// "pulse_compute.py"), quoted an engine's error text ("planning export did not land") and began with working commentary ("Status: I've
// pulled …", "I'm writing up the trace now"). The same prompt for both lanes now says: begin with the report, name systems not files in
// the three parts (file names, scripts and tools only in the Data basis line), and say in plain words what a failed step could not give.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promptFor } from '../src/main/compare-run.ts';

const p = promptFor('Write the morning report for site werk1.', 'Europe/Berlin', 'python3');

test('W1 the answer begins with the report — no working commentary before it', () => {
  assert.match(p, /begin directly with "1\. Short answer"/i);
  assert.match(p, /never describe what you did, are doing or will do/i);
});
test('W2 the three parts name the system an export comes from, never a file, script or tool name', () => {
  assert.match(p, /In parts 1 to 3 name the system/i);
  assert.match(p, /file names, scripts and tools only in the "Data basis:" line/i);
  assert.doesNotMatch(p, /source \(file or tool\)/);
});
test('W3 a step that failed is told in plain words, never by its error text', () => {
  assert.match(p, /never quote an error message/i);
});
// QA review v0.3.0-rc1: "some counting was refused as a command", "asks for permission to run a script"
test('W4 an answer never talks about permissions or refused commands and never asks for permission', () => {
  assert.match(p, /Never write about permissions, refused or blocked commands, or ask for permission/);
  assert.match(p, /Name the figure that could not be computed/);
});
// QA review v0.3.0-rc3: "`qty_found` is 1", "`MFG_DOWNTIME_COST_PER_HOUR`", "the shell was not available"
test('W5 parts 1 to 3 speak plant language — no field or variable names, no code formatting, nothing about shells or tools', () => {
  assert.match(p, /In parts 1 to 3 write plant language: no field, column or variable names, no code formatting/);
  assert.match(p, /nothing about shells, tools, engines or queries/);
});
// QA review v0.3.0-rc4: "in this folder", "the walk was cut off at the time limit", "still loading"
test('W6 what is missing is told as plant data, never as folder, walk, loading or time limit', () => {
  assert.match(p, /Say what is missing as plant data, never how it was fetched/);
  assert.match(p, /"in this folder", "the walk was cut off", "still loading" or "time limit"/);
});

// A stand-in for playwright-core, loaded before smoke/windows-journey.cjs (node --require): a page with the activation window open, whose
// clicked button does what JOURNEY_CASE names. Only the browser is replaced — the journey itself runs unchanged.
//   reload    the activation worked and the page starts again while the journey is asking it something: that call is rejected with
//             Playwright's own words, the page after it has no open window
//   refused   the activation failed: the window stays open and says why
//   gone      the program closed: every later call is rejected
'use strict';
const Module = require('node:module');

// the journey waits for a real program in seconds; here nothing has to be waited for
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, (ms ?? 0) / 1000, ...args);

const mode = process.env.JOURNEY_CASE;
let activationOpen = true, clicked = false, reloaded = false;
// what the journey's page functions read: only the activation window exists
globalThis.document = {
  getElementById: (id) => (id === 'activate' ? { open: activationOpen } : null),
  querySelector: () => null,
};
const page = {
  url: () => 'app://explorer/index.html',
  on: () => undefined,
  screenshot: async () => undefined,
  textContent: async (sel) => (sel === '#act-msg' && mode === 'refused' ? 'The demo has ended' : ''),
  click: async () => { clicked = true; },
  evaluate: async (fn, arg) => {
    if (clicked && mode === 'gone') throw new Error('page.evaluate: Target page, context or browser has been closed');
    if (clicked && mode === 'reload' && !reloaded) {
      reloaded = true; activationOpen = false;
      throw new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation');
    }
    return fn(arg);
  },
};
const browser = { contexts: () => [{ pages: () => [page] }], close: async () => undefined };
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'playwright-core' ? { chromium: { connectOverCDP: async () => browser } } : load.call(this, request, ...rest);
};

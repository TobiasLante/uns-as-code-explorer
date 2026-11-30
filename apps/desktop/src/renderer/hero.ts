// The right side of the Connect page: the three steps with their real state (model loaded, broker connected) and the way into the tabs.
import type { ExplorerApi } from '../main/api.ts';
import { esc } from './panels.ts';

type Hero = NonNullable<Awaited<ReturnType<ExplorerApi['hero']>>>;

// 0.2.0 D2 (owner 27.10.: "die Landing Page ist komplett überfrachtet"): the title, one sentence and the three steps with their real state;
// the profile excerpt and the plant tree are in the Model Explorer
const intro = `<h1 class="hero-title"><img class="hero-logo" src="icon.svg" alt="">UNS-as-Code <span class="or">Explorer</span></h1>
<p class="hero-sub">Read your Unified Namespace against its model: what flows on the broker, what the model promises, and where they differ. Read only.</p>`;

const step = (n: number, title: string, state: string, cls: 'done' | 'open' | 'opt', body: string): string =>
  `<li class="hs ${cls}"><span class="hs-n">${cls === 'done' ? '✓' : n}</span><div><div class="hs-t"><b>${title}</b><span class="hs-s">${state}</span></div><div class="hs-b">${body}</div></div></li>`;

/** the start page's steps (model, broker, Claude) with what is done and what is next; no state yet: every step still open */
export function heroHtml(h: Hero | undefined): string {
  const model = h
    ? step(1, 'Model', `${esc(h.tag)} · ${esc(h.commit)}`, 'done', h.problems.length === 0 ? 'read completely' : `<a href="#" data-go="gaps" class="bad">${h.problems.length === 1 ? '1 file it cannot use' : `${h.problems.length} files it cannot use`}</a>`)
    : step(1, 'Model', 'not loaded', 'open', 'the UNS-as-Code model of the broker, your own model git, or a folder');
  const broker = h?.connected
    ? step(2, 'Broker', esc(h.url), 'done', 'live values on')
    : step(2, 'Broker', 'not connected', 'opt', 'optional: NATS, MQTT or Kafka with a read-only login, for live values');
  const go = ['topics:Topics', 'model:Model Explorer', 'follow:Follow', 'gaps:Gaps'].map((x) => { const [t, l] = x.split(':'); return `<a href="#" class="hs-go" data-go="${t}">${l}</a>`; }).join('');
  return `${intro}<ol class="hero-steps2">${model}${broker}${step(3, 'Explore', '', 'open', go)}</ol>`;
}

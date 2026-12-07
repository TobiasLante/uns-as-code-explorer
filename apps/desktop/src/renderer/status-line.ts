/** The header's status line. The bar has room for one short line: on it what a person needs at a glance (which key, which broker,
 *  how many topics); the full text, with the broker's address, the message count and the index's pointers, goes into its tooltip.
 *  With everything on the line it ran over the bar's edge and the end was cut off. */

/** what the connection reports: connected or not, the broker's address, the topics and messages seen, the index's pointers */
export interface StatusIn { connected: boolean; url: string; topics: number; messages: number; index?: { pointers: number } }

/** The status line and its tooltip.
 *  @param st               the connection's state
 *  @param keyWord          how the person is signed in, e.g. "2-hour key" (empty when there is no key)
 *  @param connectingSince  when the current attempt to connect started (ms); 0 when none is running
 *  @returns `line` for the bar and `title` for its tooltip */
export function statusText(st: StatusIn, keyWord: string, connectingSince: number): { line: string; title: string } {
  if (!st.connected) {
    const notConnected = connectingSince > 0 ? 'connecting …' : 'not connected';
    return { line: notConnected, title: notConnected };
  }
  const key = keyWord !== '' ? `${keyWord} · ` : '';
  const topics = `${st.topics.toLocaleString('en')} topics`;
  // the broker by its host name: the scheme (wss://) and a trailing slash say nothing to a person and cost room on the line
  const host = st.url.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '');
  const pointers = st.index ? ` · index ${st.index.pointers.toLocaleString('en')} pointers` : '';
  return {
    line: `${key}${host} · ${topics}`,
    title: `${key}${st.url} · ${topics} · ${st.messages.toLocaleString('en')} msgs${pointers}`,
  };
}

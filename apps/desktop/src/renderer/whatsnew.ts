// 0.2.0 N1: "what's new" — the changes of this version from the CHANGELOG shipped with the app; shown at start until the person ticks
// "don't show again" for this version (a newer version shows its own changes once more)
export function parseChangelog(md: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let cur: string[] | undefined;
  // 0.2.21 (owner 18.11.2026: "unter windows erscheint nicht das pop-up"): the Windows build checks the repo out with CRLF line ends
  for (const raw of md.split(/\r?\n/)) {
    const h = /^##\s+(\d+\.\d+\.\d+)\b/.exec(raw);
    if (h) { cur = out[h[1]!] = []; continue; }
    if (cur === undefined) continue;
    const item = /^-\s+(.*)$/.exec(raw);
    if (item) cur.push(item[1]!.trim());
    else if (/^\s+\S/.test(raw) && cur.length > 0) cur[cur.length - 1] += ' ' + raw.trim();
  }
  return out;
}

export function whatsNewFor(version: string, seen: string | undefined, changes: Record<string, string[]>): string[] | undefined {
  const lines = changes[version];
  if (lines === undefined || lines.length === 0 || seen === version) return undefined;
  return lines;
}

/** 0.2.12: one changelog line as HTML — escaped first, then **bold** and `code` (the CHANGELOG writes them; they showed as raw stars) */
export function changeHtml(line: string, esc: (t: string) => string): string {
  return esc(line).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
}

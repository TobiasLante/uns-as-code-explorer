// 0.2.21: the edition of the access key (pure — the desktop and the tablet)
/** 0.2.21 (owner 18.11.2026: "logo special edition … der zugangstoken NATS ist ja nur special"): the edition comes from the access key — the
 *  user JWT's tag edition:special (set by the key's issuer). Read for display only; the broker checks the key. */
export function editionOf(key: string | undefined): { name: string; until?: string } | undefined {
  if (typeof key !== 'string') return undefined;
  const parts = key.trim().split('.');
  if (parts.length !== 3) return undefined;
  let c: { exp?: unknown; nats?: { tags?: unknown } };
  try {
    const b64 = parts[1]!.replace(/-/g, '+').replace(/_/g, '/');
    c = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (x) => x.charCodeAt(0)))) as typeof c;
  } catch { return undefined; }
  const tags = Array.isArray(c.nats?.tags) ? c.nats!.tags as unknown[] : [];
  if (!tags.includes('edition:special')) return undefined;
  return { name: 'Special Edition', ...(typeof c.exp === 'number' ? { until: new Date(c.exp * 1000).toISOString().slice(0, 10) } : {}) };
}

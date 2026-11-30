// node:net for the tablet build: only isIP is used (connector-nats, for tls:// — which the tablet does not dial)
export function isIP(s: string): number { return /^\d{1,3}(\.\d{1,3}){3}$/.test(s) ? 4 : s.includes(':') ? 6 : 0; }
export default { isIP };

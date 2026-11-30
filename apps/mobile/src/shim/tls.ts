// node:tls for the tablet build: the tablet dials no tls:// (only ws:// and wss://, the WebView does the TLS)
export function checkServerIdentity(): undefined { return undefined; }
export default { checkServerIdentity };

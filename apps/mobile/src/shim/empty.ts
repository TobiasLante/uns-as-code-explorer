// Node fallbacks of libraries that the WebView never takes (nats.js: require('crypto') only without crypto.getRandomValues; nkeys:
// require('util') only without TextEncoder) — resolved to nothing
export default {};

// node:os for the shared code on the tablet: only the temporary folder's name (the tablet writes no files there)
export function tmpdir(): string { return '/tmp'; }
export default { tmpdir };

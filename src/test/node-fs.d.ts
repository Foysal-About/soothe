// the one Node API the tests use (reading model files); the app's tsconfig deliberately has no Node types
declare module 'node:fs' { export function readFileSync(path: string): Uint8Array }

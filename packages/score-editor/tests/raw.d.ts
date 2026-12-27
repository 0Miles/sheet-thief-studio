// Vite gives a file imported with `?raw` as text: how the tests read the key tables (tables.ts).
declare module "*?raw" {
  const text: string;
  export default text;
}

// All the tests ask of Node, to see what is let go (undo.test.ts): the package itself has no Node types.
declare module "node:v8" {
  export function setFlagsFromString(flags: string): void;
}
declare module "node:vm" {
  export function runInNewContext(code: string): unknown;
}

// Loads classic scripts from src/js into a fresh vm context whose global is `self`, as in a page or a worker.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'js');

export function load(files, extra = {}) {
  const sandbox = {
    console, atob, btoa, TextDecoder, TextEncoder, URL, AbortController,
    // Late-bound so node:test mock.timers and a test-provided fetch are honoured.
    setTimeout: (...a) => setTimeout(...a),
    clearTimeout: (...a) => clearTimeout(...a),
    setInterval: (...a) => setInterval(...a),
    clearInterval: (...a) => clearInterval(...a),
    fetch: (...a) => fetch(...a),
    ...extra
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox, { filename: f });
  return sandbox.KP;
}

// Values built in the vm realm have foreign prototypes; deepStrictEqual needs plain copies.
export const plain = (v) => JSON.parse(JSON.stringify(v));

// Runs a WASI build of an example: node run-wasi.mjs <file.wasm> [--chromium]
//
// Gives the module just a clock and somewhere to print. Node's own WASI support crashes when
// the module's memory grows.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

async function run(bytes) {
  let memory;
  let output = '';
  const view = () => new DataView(memory.buffer);
  const provided = {
    clock_time_get(_clock, _precision, out) {
      view().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true);
      return 0;
    },
    fd_write(_file, parts, count, written) {
      let total = 0;
      for (let i = 0; i < count; i++) {
        const start = view().getUint32(parts + 8 * i, true);
        const length = view().getUint32(parts + 8 * i + 4, true);
        output += new TextDecoder().decode(new Uint8Array(memory.buffer, start, length));
        total += length;
      }
      view().setUint32(written, total, true);
      return 0;
    },
    environ_sizes_get(count, size) {
      view().setUint32(count, 0, true);
      view().setUint32(size, 0, true);
      return 0;
    },
    environ_get: () => 0,
    proc_exit(code) {
      throw new Error(`exited with ${code}\n${output}`);
    },
  };
  const module = await WebAssembly.compile(new Uint8Array(bytes));
  const missing = WebAssembly.Module.imports(module).filter(({ name }) => !(name in provided));
  if (missing.length > 0) throw new Error(`not provided: ${missing.map((m) => m.name)}`);
  const { exports } = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: provided });
  memory = exports.memory;
  exports._start();
  return output;
}

const bytes = await readFile(process.argv[2]);
if (process.argv.includes('--chromium')) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  console.log(await page.evaluate(`(${run})(${JSON.stringify([...bytes])})`));
  await browser.close();
} else {
  console.log(await run(bytes));
}

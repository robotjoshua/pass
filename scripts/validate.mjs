// PASS's validation suite. With the dev server running (`npm run dev`), it
// opens PASS in a headless Edge or Chrome with a fresh profile, draws every
// effect, preset and composition with PASS's own renderer, and checks each
// (see `.claude/skills/pass-qa`). It writes the docs pictures and, asked to,
// times each effect on the GPU.
//
//   npm run validate -- [--only id,id] [--thumbs missing|all|none]
//                       [--compositions-only] [--bench] [--url http://[::1]:5173/]
//
// It opens the dev server at [::1], on Vite's port 5173 or else 5180, the
// port the author's launcher uses, never at localhost: [::1] is another
// origin, so the stack saved in the author's browser is left alone.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCREENSHOTS = join(ROOT, 'docs', 'screenshots');

const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

/** Where the dev server is looked for, in order, unless `--url` names it. */
const DEV_SERVERS = ['http://[::1]:5173/', 'http://[::1]:5180/'];

/** Read `--name value` and `--flag` options. */
function readOptions(args) {
  const options = {
    only: [],
    thumbs: 'missing',
    compositionsOnly: false,
    bench: false,
    url: null,
  };
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at];
    if (arg === '--only') options.only = (args[++at] ?? '').split(',').filter(Boolean);
    else if (arg === '--thumbs') options.thumbs = args[++at] ?? 'missing';
    else if (arg === '--compositions-only') options.compositionsOnly = true;
    else if (arg === '--bench') options.bench = true;
    else if (arg === '--url') options.url = args[++at] ?? null;
    else throw new Error(`Unknown option ${arg}`);
  }
  return options;
}

const write = (text) => process.stdout.write(`${text}\n`);

/** The ids that have no docs picture yet. */
function missingPictures(ids, folder) {
  return ids.filter((id) => !existsSync(join(folder, `${id}.webp`)));
}

/** Talk to a page over the DevTools protocol. */
async function connect(port) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${String(port)}/json/list`)).json();
      const page = pages.find((each) => each.type === 'page');
      if (page) {
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          socket.onopen = resolve;
          socket.onerror = reject;
        });
        let next = 1;
        const waiting = new Map();
        const events = [];
        socket.onmessage = (message) => {
          const data = JSON.parse(String(message.data));
          if (data.id && waiting.has(data.id)) {
            waiting.get(data.id)(data);
            waiting.delete(data.id);
          } else if (data.method) {
            events.push(data);
          }
        };
        const send = (method, params = {}) =>
          new Promise((resolve) => {
            const id = next++;
            waiting.set(id, resolve);
            socket.send(JSON.stringify({ id, method, params }));
          });
        return { socket, send, events };
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('The browser did not start.');
}

/**
 * Ask the browser to quit, which ends every process it started. Killing the
 * process `spawn` returned is not enough on Windows: Edge's launcher hands
 * over to a browser process of its own, which outlives it.
 */
async function closeBrowser(port) {
  try {
    const version = await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json();
    const socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    const closed = new Promise((resolve) => {
      socket.onclose = resolve;
      setTimeout(resolve, 3000);
    });
    socket.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await closed;
  } catch {
    // It had already stopped.
  }
}

/** Stop any process still running with this profile, the last resort on Windows. */
function killByProfile(profile) {
  const script = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${profile}') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  try {
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      stdio: 'ignore',
    });
  } catch {
    // Nothing was left to stop.
  }
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  const browser = BROWSERS.find((path) => existsSync(path));
  if (!browser) {
    throw new Error('No Edge or Chrome found to draw in.');
  }
  const candidates = options.url ? [options.url] : DEV_SERVERS;
  let found = null;
  for (const url of candidates) {
    try {
      await fetch(url);
      found = url;
      break;
    } catch {
      // Not this one.
    }
  }
  options.url = found;
  if (!options.url) {
    throw new Error(
      `The dev server is not running at ${candidates.join(' or ')}. Start it with npm run dev.`,
    );
  }

  const profile = mkdtempSync(join(tmpdir(), 'pass-validate-'));
  const port = 9300 + Math.floor(Math.random() * 600);
  const child = spawn(
    browser,
    [
      '--headless=new',
      `--remote-debugging-port=${String(port)}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--disable-extensions',
      '--ignore-gpu-blocklist',
      '--enable-gpu',
      '--disable-gpu-vsync',
      '--disable-frame-rate-limit',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  try {
    const { socket, send, events } = await connect(port);
    await send('Page.enable');
    await send('Page.navigate', { url: options.url });
    for (let waited = 0; waited < 300; waited += 1) {
      if (events.some((event) => event.method === 'Page.loadEventFired')) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    // Which pictures are wanted depends on which exist, which only this side can see.
    const listed = await send('Runtime.evaluate', {
      expression: `Promise.all([import('/src/shaders/effects.ts'), import('/src/presets/compositions.ts')]).then(([e, c]) => ({ effects: e.EFFECTS.map((x) => x.id), compositions: c.COMPOSITIONS.map((x) => x.id) }))`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (listed.result.exceptionDetails) {
      throw new Error(JSON.stringify(listed.result.exceptionDetails).slice(0, 2000));
    }
    const { effects, compositions } = listed.result.result.value;
    const effectIds = options.compositionsOnly
      ? []
      : options.only.length > 0
        ? effects.filter((id) => options.only.includes(id))
        : effects;
    const compositionIds =
      options.only.length > 0
        ? compositions.filter((id) => options.only.includes(id))
        : compositions;
    const thumbnails =
      options.thumbs === 'none'
        ? []
        : options.thumbs === 'all'
          ? [...effectIds, ...compositionIds]
          : [
              ...missingPictures(effectIds, SCREENSHOTS),
              ...missingPictures(compositionIds, join(SCREENSHOTS, 'compositions')),
            ];

    const request = {
      only: options.only,
      effects: !options.compositionsOnly,
      compositions: true,
      thumbnails,
      bench: options.bench,
    };
    const reply = await send('Runtime.evaluate', {
      expression: `import('/scripts/validate-page.ts').then((page) => page.validate(${JSON.stringify(request)}))`,
      awaitPromise: true,
      returnByValue: true,
    });
    socket.close();
    if (reply.result.exceptionDetails) {
      throw new Error(JSON.stringify(reply.result.exceptionDetails).slice(0, 3000));
    }
    const result = reply.result.result.value;

    write(`GPU: ${result.gpu}`);
    for (const line of result.lines) write(line);
    for (const thumbnail of result.thumbnails) {
      const path = join(SCREENSHOTS, `${thumbnail.name}.webp`);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from(thumbnail.data, 'base64'));
      write(`wrote ${path}`);
    }
    if (result.timings.length > 0) {
      write('');
      write(
        'Time at 1920x1080 in ms: GPU is the median from timer queries; CPU is the mean time render() takes to return',
      );
      for (const timing of result.timings) {
        const gpu = timing.gpu === null ? 'not measured' : timing.gpu.toFixed(2);
        write(
          `${timing.subject.padEnd(28)} ${timing.quality.padEnd(5)} gpu ${gpu.padStart(7)}  cpu ${timing.cpu.toFixed(2).padStart(6)}  draws ${String(timing.draws).padStart(4)}  ${timing.megabytes.toFixed(0).padStart(4)} MB`,
        );
      }
    }
    write('');
    write(`${String(result.checked)} checked, ${String(result.failures.length)} failed`);
    if (result.failures.length > 0) process.exitCode = 1;
  } finally {
    // A Chromium browser runs as a tree of processes; stop all of them.
    await closeBrowser(port);
    if (process.platform === 'win32') {
      killByProfile(profile);
    } else {
      child.kill();
    }
    // The browser may hold the profile for a moment after it is told to stop.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

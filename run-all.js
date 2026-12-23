const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const SCRIPTS = [
  { script: 'scrape-antam.js',   output: 'antam.json' },
  { script: 'scrape-emasku.js',  output: 'emasku.json' },
  { script: 'scrape-galeri24.js',output: 'galery24.json' },
  { script: 'scrape-ubs.js',     output: 'ubs.json' },
];

function run({ script, output }) {
  return new Promise((resolve, reject) => {
    console.log(`[${script}] starting...`);
    execFile('node', [script], { cwd: __dirname }, (err, stdout, stderr) => {
      if (err) {
        console.error(`[${script}] failed: ${stderr || err.message}`);
        return reject(err);
      }

      const outPath = path.join(__dirname, output);
      fs.writeFileSync(outPath, stdout.trim());
      console.log(`[${script}] done → ${output}`);
      resolve();
    });
  });
}

const LAST_RUN_PATH = path.join(__dirname, 'last-run.json');

function saveLastRun(succeeded) {
  // WITA = UTC+8
  const now = new Date();
  const wita = new Date(now.getTime() + 8 * 60 * 60 * 1000);

  const pad = (n) => String(n).padStart(2, '0');
  const formatted =
    `${wita.getUTCFullYear()}-${pad(wita.getUTCMonth() + 1)}-${pad(wita.getUTCDate())} ` +
    `${pad(wita.getUTCHours())}:${pad(wita.getUTCMinutes())}:${pad(wita.getUTCSeconds())} WITA`;

  let previous = {};
  try {
    previous = JSON.parse(fs.readFileSync(LAST_RUN_PATH, 'utf8'));
  } catch (_) {}

  // Per-source timestamps, so a source that failed keeps the time of its last good scrape.
  const sources = {};
  for (const { output } of SCRIPTS) {
    sources[output] = succeeded.includes(output)
      ? formatted
      : previous.sources?.[output] ?? previous.last_run ?? null;
  }

  fs.writeFileSync(LAST_RUN_PATH, JSON.stringify({ last_run: formatted, sources }, null, 2));
  console.log(`Last run saved: ${formatted}`);
}

// Usage: node run-all.js [name...]   e.g. "node run-all.js antam" to refresh only Antam.
(async () => {
  const names = process.argv.slice(2);
  const nameOf = ({ script }) => script.replace(/^scrape-|\.js$/g, '');
  const unknown = names.filter((n) => !SCRIPTS.some((s) => nameOf(s) === n));
  if (unknown.length) {
    console.error(`Unknown source: ${unknown.join(', ')}. Available: ${SCRIPTS.map(nameOf).join(', ')}`);
    process.exit(1);
  }
  const selected = names.length ? SCRIPTS.filter((s) => names.includes(nameOf(s))) : SCRIPTS;

  const results = await Promise.allSettled(selected.map(run));
  const succeeded = selected.filter((_, i) => results[i].status === 'fulfilled').map((s) => s.output);
  const failed = selected.filter((_, i) => results[i].status === 'rejected');

  // One blocked site must not discard the prices the other scrapers fetched.
  if (succeeded.length) saveLastRun(succeeded);
  for (const { script } of failed) {
    const msg = `${script} failed; its previous prices were kept`;
    console.error(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : msg);
  }
  if (!succeeded.length) process.exit(1);
  console.log(`\nDone: ${succeeded.length} updated, ${failed.length} failed.`);
})();

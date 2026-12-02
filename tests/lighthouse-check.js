// Runs Lighthouse against the local site and fails if a score drops. SEO is not enforced: the page is
// deliberately `noindex` (private survey), which Lighthouse scores as a failing "is-crawlable" check.
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const MIN = { performance: 0.9, accessibility: 1, 'best-practices': 1 };   // shared CI machines are slower than a laptop
const ATTEMPTS = 3;   // tries per page when a measurement fails or comes back as 0
const port = 4174;
const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
const lh = path.join(__dirname, '..', 'node_modules', '.bin', 'lighthouse');
let failed = false;
try {
  for (const [page, preset] of [['index.html', 'mobile'], ['index.html', 'desktop'], ['dashboard.html', 'mobile'], ['dashboard.html', 'desktop']]) {
    const out = path.join(os.tmpdir(), `lh-${page}-${preset}.json`);
    const args = [`http://127.0.0.1:${port}/${page}`, '--chrome-flags=--headless=new --no-sandbox', '--output=json', `--output-path=${out}`, '--quiet'];
    if (preset === 'desktop') args.push('--preset=desktop');
    // A score of 0 (or a missing one) means Lighthouse could not measure the page, which happens now and
    // then on a busy CI machine. Run it again instead of failing the build on a bad measurement.
    let r = null;
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        execFileSync(lh, args, { stdio: 'ignore', timeout: 120000, env: process.env });
        r = JSON.parse(fs.readFileSync(out, 'utf8'));
      } catch (e) {
        r = null;
        console.error(`Lighthouse failed to run on ${page} ${preset} (attempt ${attempt} of ${ATTEMPTS}; is Chrome installed? set CHROME_PATH):`, e.message);
        continue;
      }
      const unmeasured = Object.keys(MIN).filter(cat => !r.categories[cat] || !r.categories[cat].score);
      if (!unmeasured.length) break;
      console.error(`Lighthouse could not measure ${unmeasured.join(', ')} on ${page} ${preset} (attempt ${attempt} of ${ATTEMPTS})`);
      if (attempt === ATTEMPTS) break;
    }
    if (!r) { failed = true; continue; }
    for (const [cat, min] of Object.entries(MIN)) {
      const score = r.categories[cat].score;
      const ok = score >= min;
      console.log(`${page.padEnd(15)} ${preset.padEnd(8)} ${cat.padEnd(15)} ${Math.round(score * 100)} ${ok ? 'ok' : 'FAIL (needs ' + Math.round(min * 100) + ')'}`);
      if (!ok) failed = true;
    }
  }
} finally { server.kill(); }
process.exit(failed ? 1 : 0);

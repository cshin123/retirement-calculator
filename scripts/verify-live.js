/**
 * Checks that the live site is, byte for byte, what the pipeline built.
 *
 *   node scripts/verify-live.js https://example.github.io/site/ manifest.sha256 [commit]
 *
 * Saves the live site's manifest to the path given, so its signature can be checked next. With a
 * commit, it first waits for that release to appear, as a deploy takes a while to spread.
 */
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const WAIT_MS = 5 * 60_000;
const RETRY_MS = 10_000;
const AT_ONCE = 8;

const [address, manifestPath, commit] = process.argv.slice(2);
if (!address || !manifestPath) {
  console.error('Usage: node scripts/verify-live.js <site address> <manifest path> [commit]');
  process.exit(2);
}
const base = address.endsWith('/') ? address : `${address}/`;

async function download(file) {
  const url = new URL(file, base);
  // Skips copies of the last release that are still in a cache.
  url.searchParams.set('check', Date.now());
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function problemsWithRelease() {
  if (commit) {
    const live = JSON.parse(await download('release.json')).commit;
    if (live !== commit) return [`The live site is ${live}, not ${commit}`];
  }
  const manifest = await download('manifest.sha256');
  await writeFile(manifestPath, manifest);
  const entries = manifest
    .toString()
    .trimEnd()
    .split('\n')
    .map((line) => /^([0-9a-f]{64}) {2}(.+)$/.exec(line));
  if (entries.includes(null)) return ['The manifest is malformed'];

  const problems = [];
  const check = async ([, expected, file]) => {
    try {
      const actual = createHash('sha256')
        .update(await download(file))
        .digest('hex');
      if (actual !== expected) problems.push(`${file}: changed since it was built`);
    } catch (error) {
      problems.push(error.message);
    }
  };
  const queue = entries.values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const entry of queue) await check(entry);
    }),
  );
  if (!problems.length) console.log(`All ${entries.length} live files match the manifest.`);
  return problems;
}

const deadline = Date.now() + (commit ? WAIT_MS : 0);
for (;;) {
  const problems = await problemsWithRelease().catch((error) => [error.message]);
  if (!problems.length) break;
  if (Date.now() + RETRY_MS > deadline) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`Not there yet (${problems[0]}). Trying again.`);
  await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
}

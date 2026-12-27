/**
 * Checks that the live site is, byte for byte, what a manifest says.
 *
 *   node scripts/verify-live.js https://example.github.io/site/ manifest.sha256 [--wait]
 *
 * Check the manifest's signature first, because this trusts it. With --wait, it gives a new
 * release a few minutes to spread.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const WAIT_MS = 5 * 60_000;
const RETRY_MS = 10_000;
const AT_ONCE = 8;

const [address, manifestPath, wait] = process.argv.slice(2);
if (!address || !manifestPath) {
  console.error('Usage: node scripts/verify-live.js <site address> <manifest> [--wait]');
  process.exit(2);
}
const base = address.endsWith('/') ? address : `${address}/`;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const manifest = await readFile(manifestPath, 'utf8');
const entries = manifest
  .trimEnd()
  .split('\n')
  .map((line) => {
    const match = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!match) throw new Error(`Not a manifest line: ${line}`);
    return { expected: match[1], file: match[2] };
  });

/** @returns {Promise<string|null>} What's wrong with the live copy, if anything. */
async function problemWith({ file, expected }) {
  const url = new URL(file, base);
  // Skips copies of the last release that are still in a cache.
  url.searchParams.set('check', Date.now());
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) return `${file}: HTTP ${response.status}`;
    const actual = sha256(Buffer.from(await response.arrayBuffer()));
    return actual === expected ? null : `${file}: not what the manifest says`;
  } catch (error) {
    return `${file}: ${error.message}`;
  }
}

async function findProblems() {
  // If this differs, a different release is live, and every file would only say so again.
  const release = await problemWith({ file: 'manifest.sha256', expected: sha256(manifest) });
  if (release) return [release];

  const problems = [];
  const queue = entries.values();
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      for (const entry of queue) problems.push(await problemWith(entry));
    }),
  );
  return problems.filter(Boolean);
}

const deadline = Date.now() + (wait === '--wait' ? WAIT_MS : 0);
let problems = await findProblems();
while (problems.length && Date.now() + RETRY_MS < deadline) {
  console.log(`Not there yet (${problems[0]}). Trying again.`);
  await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  problems = await findProblems();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`All ${entries.length} live files match the manifest.`);

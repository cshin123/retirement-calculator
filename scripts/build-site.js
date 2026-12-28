/**
 * Puts the public part of the repository in one folder, ready to deploy.
 *
 *   node scripts/build-site.js [folder]
 *
 * Nothing is compiled, so what visitors run is what was reviewed. Three files are added:
 *   release.json     the commit the site came from
 *   sbom.cdx.json    the third-party code and services in it (CycloneDX)
 *   manifest.sha256  a checksum for every other file, which the pipeline signs
 *
 * It uses only Node itself, and the same commit always gives the same bytes.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Everything visitors can download. Anything else in the repository stays out. */
const PUBLIC = ['index.html', 'icon.svg', '3d', 'assets', 'src', 'styles', 'vendor'];

const root = fileURLToPath(new URL('..', import.meta.url));
const site = process.argv[2] ?? join(root, '_site');

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const hash = (data, kind) => createHash(kind).update(data);
const asJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** An id in the usual UUID form. It comes from the commit, so a rebuild gives the same one. */
function idFor(commit) {
  const hex = hash(commit, 'sha256').digest('hex');
  const parts = [hex.slice(0, 8), hex.slice(8, 12), `8${hex.slice(13, 16)}`];
  return [...parts, `a${hex.slice(17, 20)}`, hex.slice(20, 32)].join('-');
}

async function softwareInSite(commit) {
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  const { version, license } = lock.packages['node_modules/three'];
  // The folder is named after the version, so this fails if the two ever disagree.
  const file = `vendor/three-${version}/three.module.min.js`;
  const code = await readFile(join(root, file));
  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber: `urn:uuid:${idFor(commit)}`,
    version: 1,
    metadata: {
      component: { type: 'application', name: lock.name, version: lock.version },
    },
    components: [
      {
        type: 'library',
        name: 'three',
        version,
        purl: `pkg:npm/three@${version}`,
        licenses: [{ license: { id: license } }],
        hashes: [{ alg: 'SHA-256', content: hash(code, 'sha256').digest('hex') }],
        evidence: { occurrences: [{ location: file }] },
      },
    ],
    services: [
      {
        name: 'Google Fonts',
        endpoints: ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
        'x-trust-boundary': true,
      },
    ],
  };
}

async function filesIn(folder) {
  const entries = await readdir(folder, { recursive: true });
  const files = [];
  for (const entry of entries) {
    const info = await lstat(join(folder, entry));
    if (info.isFile()) files.push(entry);
    else if (!info.isDirectory()) throw new Error(`Only plain files can be published: ${entry}`);
  }
  return files.sort();
}

// Files Git doesn't know about could be anything, so they never go out.
const tracked = git('ls-files', '-z', '--', ...PUBLIC)
  .split('\0')
  .filter(Boolean);

await rm(site, { recursive: true, force: true });
for (const file of tracked) {
  const target = join(site, file);
  await mkdir(dirname(target), { recursive: true });
  await cp(join(root, file), target, { verbatimSymlinks: true });
}
const commit = git('rev-parse', 'HEAD');
await writeFile(join(site, 'release.json'), asJson({ commit }));
await writeFile(join(site, 'sbom.cdx.json'), asJson(await softwareInSite(commit)));

const files = await filesIn(site);
const lines = await Promise.all(
  files.map(async (file) => {
    const sum = hash(await readFile(join(site, file)), 'sha256').digest('hex');
    return `${sum}  ${file}\n`;
  }),
);
await writeFile(join(site, 'manifest.sha256'), lines.join(''));
console.log(`Built ${files.length} files in ${site}`);

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const run = promisify(execFile);
const script = (name) => join(root, 'scripts', name);

describe('vendored code', () => {
  it('is the published three.js, unchanged', async () => {
    const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
    const { version } = lock.packages['node_modules/three'];
    for (const [ours, theirs] of [
      ['three.module.min.js', 'build/three.module.min.js'],
      ['LICENSE', 'LICENSE'],
    ]) {
      const vendored = await readFile(join(root, `vendor/three-${version}`, ours));
      const published = await readFile(join(root, 'node_modules/three', theirs));
      assert.ok(vendored.equals(published), ours);
    }
  });
});

describe('the built site', () => {
  let folder;
  let site;
  let server;
  let address;

  before(async () => {
    folder = await mkdtemp(join(tmpdir(), 'site-'));
    site = join(folder, 'site');
    execFileSync(process.execPath, [script('build-site.js'), site]);
    server = createServer(async (request, response) => {
      const { pathname } = new URL(request.url, 'http://localhost');
      try {
        response.end(await readFile(join(site, decodeURIComponent(pathname))));
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    address = `http://127.0.0.1:${server.address().port}/`;
  });

  after(async () => {
    server.close();
    await rm(folder, { recursive: true });
  });

  const verify = () =>
    run(process.execPath, [script('verify-live.js'), address, join(site, 'manifest.sha256')]);

  it('holds only what visitors need', async () => {
    const manifest = await readFile(join(site, 'manifest.sha256'), 'utf8');
    const files = manifest.match(/(?<= {2}).+$/gm);
    assert.ok(files.includes('index.html'));
    assert.ok(files.includes('3d/index.html'));
    for (const file of files) {
      assert.match(file, /^(3d|assets|src|styles|vendor)\/|^(index\.html|icon\.svg)$|\.json$/);
    }
  });

  it('lists its third-party code in a form that can be signed', async () => {
    const sbom = JSON.parse(await readFile(join(site, 'sbom.cdx.json'), 'utf8'));
    // Signing refuses a list without these three.
    assert.equal(sbom.bomFormat, 'CycloneDX');
    assert.equal(sbom.specVersion, '1.6');
    assert.match(
      sbom.serialNumber,
      /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    assert.equal(sbom.components[0].name, 'three');
  });

  it('gives the same manifest every time', async () => {
    const again = join(folder, 'again');
    execFileSync(process.execPath, [script('build-site.js'), again]);
    assert.equal(
      await readFile(join(again, 'manifest.sha256'), 'utf8'),
      await readFile(join(site, 'manifest.sha256'), 'utf8'),
    );
  });

  it('passes the live check until a file is changed', async () => {
    assert.match((await verify()).stdout, /live files match/);
    const page = join(site, 'index.html');
    const original = await readFile(page);
    await writeFile(page, `${original}<script src="https://evil.example"></script>`);
    await assert.rejects(verify(), /index\.html: not what the manifest says/);
    await writeFile(page, original);
  });
});

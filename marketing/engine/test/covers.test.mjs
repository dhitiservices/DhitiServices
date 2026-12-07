// Blog covers (owner, 7 Dec 2026): premium stock only, >= 4000 px on the long edge, saved at 2400x1350 WebP q85.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import sharp from 'sharp';

const cli = await import('../src/cli.js');

test('makeCover: 2400x1350 WebP; a new post needs a source of at least 4000 px on the long edge', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cover-'));
  const big = path.join(dir, 'big.jpg');
  const small = path.join(dir, 'small.jpg');
  await sharp({ create: { width: 4200, height: 2800, channels: 3, background: '#556677' } }).jpeg().toFile(big);
  await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#556677' } }).jpeg().toFile(small);
  const c = await cli.makeCover(big, null, { strict: true });
  const m = await sharp(c.buffer).metadata();
  assert.deepEqual([m.format, m.width, m.height], ['webp', 2400, 1350]);
  assert.deepEqual(c.source, { width: 4200, height: 2800, format: 'jpeg' });
  await assert.rejects(cli.makeCover(small, null, { strict: true }), /at least 4000 px on the long edge/);
  const preview = await cli.makeCover(small, null);
  assert.equal((await sharp(preview.buffer).metadata()).width, 2400, 'a preview still renders, with a warning');
});

test('coverStockProblems: premium stock, or an owner-library photo the owner picked', () => {
  const p = (s) => cli.coverStockProblems(cli.normalizeStock(s)[0]).join(' ');
  assert.equal(p({ id: 1, premium: true }), '');
  assert.equal(p({ id: 1, license: 'premium' }), '');
  assert.match(p({ id: 1, premium: false }), /not premium stock/);
  assert.match(p({ id: 1 }), /not premium stock/);
  assert.match(p({ provider: 'library', library_asset_id: 'a' }), /owner-library photo/);
  assert.equal(p({ provider: 'library', library_asset_id: 'a', owner_pick: true }), '');
  assert.throws(() => cli.normalizeStock({ id: 1, premium: true, aiGenerated: true }), /AI-generated/);
});

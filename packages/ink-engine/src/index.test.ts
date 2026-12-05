import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInkCellModel,
  computeTargetShares,
  InkCellCache,
  renderInkCellPixels
} from './index.js';

test('computeTargetShares enforces 18% soft floor and sums to 1', () => {
  const shares = computeTargetShares([
    { id: 'a', colorKey: 'terracotta', richness: 9.5 },
    { id: 'b', colorKey: 'jade', richness: 1.0 }
  ]);
  assert.equal(shares.length, 2);
  assert.ok(shares[1] >= 0.18, `expected floor >= 0.18, got ${shares[1]}`);
  assert.ok(shares[0] > shares[1], 'richer tag should claim larger area');
  assert.ok(Math.abs(shares[0] + shares[1] - 1) < 1e-6);
});

test('computeTargetShares gracefully handles 6 tags without negative remainder', () => {
  const shares = computeTargetShares([
    { id: '1', colorKey: 'terracotta', richness: 8 },
    { id: '2', colorKey: 'jade', richness: 2 },
    { id: '3', colorKey: 'indigo', richness: 4 },
    { id: '4', colorKey: 'ochre', richness: 1 },
    { id: '5', colorKey: 'coral', richness: 3 },
    { id: '6', colorKey: 'mint', richness: 2 }
  ]);
  assert.equal(shares.length, 6);
  const sum = shares.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-6);
  for (const s of shares) assert.ok(s > 0.12);
});

test('buildInkCellModel converges actual multi-tag area within ~2% of targetShares', () => {
  const tags = [
    { id: 'coffee', colorKey: 'terracotta', richness: 8.5 },
    { id: 'walk', colorKey: 'jade', richness: 1.2 },
    { id: 'read', colorKey: 'indigo', richness: 3.4 }
  ];
  const m = buildInkCellModel('2026-11-29', tags);
  for (let i = 0; i < tags.length; i++) {
    const err = Math.abs(m.actualShares[i] - m.targetShares[i]);
    assert.ok(err < 0.025, `tag ${i} error ${err} exceeded 2.5%`);
  }
});

test('renderInkCellPixels produces deterministic RGBA buffer and caches hits', () => {
  const cache = new InkCellCache(8);
  const tags = [{ id: 'coffee', colorKey: 'terracotta', richness: 4.0 }];
  const a = cache.getOrRender('2026-11-29', 32, tags);
  const b = cache.getOrRender('2026-11-29', 32, tags);
  assert.strictEqual(a, b);
  assert.equal(a.pixels.length, 32 * 32 * 4);

  const emptyModel = buildInkCellModel('2026-11-28', []);
  const emptyPixels = renderInkCellPixels(16, 16, emptyModel);
  assert.equal(emptyPixels.length, 16 * 16 * 4);
  assert.equal(emptyPixels[3], 255);
});

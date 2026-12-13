import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createConfirmer, createReader, findByBarcode, parseBarcode, toGrey } from '../js/barcode.js';
import { lookupOff } from '../js/off.js';

const source = readFileSync(new URL('../vendor/zxing/index.min.js', import.meta.url), 'utf8');

// ----- draws an EAN-13 barcode as greyscale pixels, so the reader is tested without a camera -----
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const flip = (s) => [...s].map((c) => (c === '0' ? '1' : '0')).join('');
const mirror = (s) => [...s].reverse().join('');
function drawEan13(code, { unit = 3, height = 120, noise = 0 } = {}) {
  const left = [...code.slice(1, 7)].map((d, i) => (PARITY[code[0]][i] === 'L' ? L[d] : mirror(flip(L[d])))).join('');
  const right = [...code.slice(7)].map((d) => flip(L[d])).join('');
  const bars = `${'0'.repeat(12)}101${left}01010${right}101${'0'.repeat(12)}`;
  const width = bars.length * unit;
  const grey = new Uint8ClampedArray(width * height);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) grey[y * width + x] = (bars[Math.floor(x / unit)] === '1' ? 40 : 215) + (random() - 0.5) * noise;
  }
  return { grey, width, height };
}

const warnings = [];
const context = vm.createContext({ console: { warn: (m) => warnings.push(m), log() {}, error() {} } });
vm.runInContext(`var self = this; ${source}`, context);
const read = createReader(context.ZXing);

test('the vendored library is the published file, unmodified', () => {
  assert.equal(createHash('sha256').update(source.replace(/\r/g, '')).digest('hex'), '3ede94153fb0c5b67a12d7adff6decd827c2b22714fdc6faecf27a8f20937ea6');
  assert.doesNotMatch(source, /\beval\(|new Function\(/); // the content security policy would block it
});

test('reads drawn barcodes, sharp and noisy, right way up and upside down', () => {
  for (const code of ['8076800195057', '5449000000996', '4006381333931']) {
    for (const noise of [0, 60]) {
      const { grey, width, height } = drawEan13(code, { noise });
      assert.equal(read(grey, width, height), code, `${code} noise ${noise}`);
      assert.equal(read(grey.slice().reverse(), width, height), code, `${code} upside down`);
    }
  }
});

test('a frame without a barcode gives nothing, and does not break the next one', () => {
  assert.equal(read(new Uint8ClampedArray(300 * 100).fill(128), 300, 100), null);
  const { grey, width, height } = drawEan13('8076800195057');
  assert.equal(read(grey, width, height), '8076800195057');
  assert.deepEqual(warnings, [], 'a frame without a code is normal and must not fill the log');
});

test('typed numbers: spaces are fine, wrong length or checksum is refused', () => {
  assert.equal(parseBarcode(' 8076800 195057 '), '8076800195057');
  assert.equal(parseBarcode('96385074'), '96385074');
  assert.equal(parseBarcode('036000291452'), '036000291452');
  for (const bad of ['8076800195058', '123', '', null, 'abcdefgh', '80768001950570']) assert.equal(parseBarcode(bad), null, String(bad));
});

test('a saved food is found by barcode, also when UPC and EAN differ by a leading zero', () => {
  const foods = [{ id: 'a', barcode: null }, { id: 'b', barcode: '0036000291452' }, { id: 'c', barcode: '8076800195057', deleted: true }];
  assert.equal(findByBarcode(foods, '036000291452').id, 'b');
  assert.equal(findByBarcode(foods, '8076800195057'), null);
});

test('a code counts only when two reads in a row agree', () => {
  const confirm = createConfirmer();
  assert.equal(confirm('1'), null);
  assert.equal(confirm('2'), null);
  assert.equal(confirm(null), null);
  assert.equal(confirm('2'), '2');
});

test('greyscale conversion', () => {
  assert.deepEqual([...toGrey(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]))], [255, 0]);
});

const answer = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

test('product lookup: found, unknown, nameless and unreachable', async () => {
  const product = { product_name: 'Spaghetti', brands: 'Barilla', nutriments: { 'energy-kcal_100g': 359, proteins_100g: 13, carbohydrates_100g: 71, fat_100g: 2 }, categories_tags: ['en:pastas'] };
  const found = await lookupOff('8076800195057', { fetchImpl: answer(200, { product }) });
  assert.equal(found.id, 'off-8076800195057');
  assert.equal(found.barcode, '8076800195057');
  assert.equal(found.incomplete, false);
  assert.equal(await lookupOff('1', { fetchImpl: answer(404, { status: 0 }) }), null);
  assert.equal(await lookupOff('1', { fetchImpl: answer(200, { status: 0 }) }), null);
  assert.equal(await lookupOff('1', { fetchImpl: answer(200, { product: {} }) }), null);
  await assert.rejects(lookupOff('1', { fetchImpl: answer(503, {}) }), /not answering/);
  await assert.rejects(lookupOff('1', { fetchImpl: async () => { throw new TypeError('x'); } }), /Could not reach/);
});

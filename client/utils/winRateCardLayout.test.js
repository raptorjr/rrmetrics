const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');

// The page loads the app stylesheet last. Rules in a <style> inside the tile
// lose to its utility classes, which drew the percentage on top of the gauge.
test('Win Rate tile layout rules live in the app stylesheet and outrank utilities', () => {
  assert.doesNotMatch(read('components/shared/WinRateCard.jsx'), /<style/);
  const css = read('styles/globals.css');
  assert.equal((css.match(/@container win-rate /g) || []).length, 3);
  assert.match(css, /\.win-rate-card \.win-rate-layout \{ display: grid;/);
  assert.doesNotMatch(css, /^\s+\.win-rate-(?!card )/m);
});

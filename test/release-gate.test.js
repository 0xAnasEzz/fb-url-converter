// Deliberately failing, to check that a failing test stops the release. Reverted next.
import { test } from 'node:test';
import assert from 'node:assert/strict';
test('release gate check (fails on purpose)', () => { assert.equal(1, 2); });

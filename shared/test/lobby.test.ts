import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MODES } from '../src/index';

it('no game mode can pick the title-screen map', () => {
  for (const mode of Object.values(MODES)) assert.ok(!mode.maps.includes('lobby'), mode.id);
});

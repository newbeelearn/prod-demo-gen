import { describe, it, expect } from 'vitest';
import { resolveConfig } from '../src/schemas/index';

describe('trace option', () => {
  it('is off by default (it limits the screencast frame size)', () => {
    expect(resolveConfig({}).trace).toBe(false);
  });

  it('can be switched on explicitly', () => {
    expect(resolveConfig({ trace: true }).trace).toBe(true);
  });
});

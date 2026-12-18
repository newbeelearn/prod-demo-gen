import { describe, it, expect } from 'vitest';
import { formatChecks, doctorExitCode, type Check } from '../src/doctor';

const good: Check = { id: 'a', name: 'a', ok: true, detail: 'x', required: true };
const badRequired: Check = { id: 'b', name: 'b', ok: false, detail: 'x', required: true };
const badOptional: Check = { id: 'c', name: 'c', ok: false, detail: 'x', required: false };

describe('doctor helpers', () => {
  it('formats ok, failed-required and failed-optional checks', () => {
    expect(formatChecks([good, badRequired, badOptional])).toBe('✓ a: x\n✗ b: x\n! c: x');
  });

  it('exit code is 0 when all required checks pass', () => {
    expect(doctorExitCode([good])).toBe(0);
    expect(doctorExitCode([good, badOptional])).toBe(0);
  });

  it('exit code is 1 when a required check fails', () => {
    expect(doctorExitCode([good, badRequired])).toBe(1);
  });
});
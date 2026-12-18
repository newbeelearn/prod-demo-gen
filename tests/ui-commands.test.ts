import { describe, it, expect } from 'vitest';
import { jobRequest, sceneArgv } from '../src/ui/commands';

describe('jobRequest', () => {
  it('builds the argv of each authoring command', () => {
    expect(jobRequest('run', { demo: 'my-demo', from: 'record', draft: true }).argv).toEqual(['run', 'my-demo', '--from=record', '--draft']);
    expect(jobRequest('new', { demo: 'my-demo', url: 'http://localhost:3000/' }).argv).toEqual(['new', 'my-demo', '--url=http://localhost:3000/']);
    expect(jobRequest('narrate', { demo: 'd', regenerate: ['a', 'b'], samples: 3 }).argv).toEqual(['narrate', 'd', '--samples=3', '--regenerate=a,b']);
    expect(jobRequest('stitch', { demo: 'd', placement: { kind: 'after', scene: 'intro' } }).argv).toEqual(['stitch', 'd', '--after=intro']);
    expect(jobRequest('codegen', { demo: 'd', placement: { kind: 'append' }, noStitch: true }).argv).toEqual(['codegen', 'd', '--append', '--no-stitch']);
    expect(jobRequest('author', { demo: 'd', goals: ['open the menu', '-x'], headed: true }).argv).toEqual([
      'author',
      'd',
      '--goal=open the menu',
      '--goal=-x',
      '--headed',
    ]);
    expect(jobRequest('lint', { demo: 'd' })).toEqual({ command: 'lint', demo: 'd', argv: ['lint', 'd'] });
  });

  it('passes the scene-level options of author and narrate', () => {
    expect(
      jobRequest('author', { demo: 'd', goals: ['pick a date'], placement: { kind: 'replace', scene: 'dates' }, fresh: true }).argv,
    ).toEqual(['author', 'd', '--goal=pick a date', '--replace=dates', '--fresh']);
    expect(jobRequest('narrate', { demo: 'd', regenerate: ['a'], instruction: '-shorter', caption: true }).argv).toEqual([
      'narrate',
      'd',
      '--regenerate=a',
      '--instruction=-shorter',
      '--caption',
    ]);
  });

  it('refuses unknown commands, unknown options and bad values', () => {
    expect(() => jobRequest('doctor', {})).toThrow(/unknown command "doctor"/);
    expect(() => jobRequest('run', { demo: 'd', shell: 'rm' })).toThrow(/run: .*Unrecognized key/);
    expect(() => jobRequest('run', { demo: 'D_1' })).toThrow(/demo: must be kebab-case/);
    expect(() => jobRequest('run', { demo: 'd', from: 'nope' })).toThrow(/from:/);
    expect(() => jobRequest('author', { demo: 'd', goals: [] })).toThrow(/goals:/);
    expect(() => jobRequest('new', { demo: 'd', url: 'javascript:alert(1)' })).toThrow(/url: must start with/);
  });
});

describe('sceneArgv', () => {
  it('builds the argv of pdg scene', () => {
    expect(sceneArgv('d', 'intro', { narration: 'Hi.', padMs: 300, clear: ['caption', 'ai'] })).toEqual([
      'scene',
      'd',
      'intro',
      '--narration=Hi.',
      '--pad-ms=300',
      '--clear=caption,ai',
    ]);
    expect(sceneArgv('d', 'intro', { remove: true, narration: 'ignored' })).toEqual(['scene', 'd', 'intro', '--remove']);
  });

  it('refuses unknown fields', () => {
    expect(() => sceneArgv('d', 'intro', { speed: 'x' })).toThrow(/scene: .*Unrecognized key/);
    expect(() => sceneArgv('d', 'intro', { clear: ['speed'] })).toThrow(/clear\.0/);
  });
});

describe('sceneArgv zoom', () => {
  it('passes --zoom and lets zoom be cleared', () => {
    expect(sceneArgv('d', 'intro', { zoom: 'off' })).toEqual(['scene', 'd', 'intro', '--zoom=off']);
    expect(sceneArgv('d', 'intro', { clear: ['zoom'] })).toEqual(['scene', 'd', 'intro', '--clear=zoom']);
    expect(() => sceneArgv('d', 'intro', { zoom: 'maybe' })).toThrow(/scene: zoom/);
  });
});

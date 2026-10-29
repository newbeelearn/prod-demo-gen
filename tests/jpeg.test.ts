import { describe, it, expect } from 'vitest';
import { jpegSize } from '../src/runtime/jpeg';

const fakeJpeg = (width: number, height: number): Buffer =>
  Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08,
    height >> 8, height & 255, width >> 8, width & 255,
    3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
  ]);

describe('jpegSize', () => {
  it('reads width and height from the SOF marker', () => {
    expect(jpegSize(fakeJpeg(1280, 800))).toEqual([1280, 800]);
    expect(jpegSize(fakeJpeg(800, 500))).toEqual([800, 500]);
  });

  it('returns null when there is no SOF marker', () => {
    expect(jpegSize(Buffer.from('hello world, this is not a jpeg'))).toBeNull();
    expect(jpegSize(Buffer.alloc(4))).toBeNull();
  });
});

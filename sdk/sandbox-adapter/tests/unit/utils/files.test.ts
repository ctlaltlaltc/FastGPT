import { describe, expect, it } from 'vitest';
import {
  fileDataToUint8Array,
  octalNumberToPosixMode,
  posixModeToOctalNumber,
  sliceLinesFromStream,
  STREAM_LINE_SLICE_MAX_BYTES
} from '@/utils/files';

const collect = async (chunks: Uint8Array[]): Promise<string> => {
  const output: Uint8Array[] = [];
  for await (const chunk of sliceLinesFromStream(
    (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
    undefined
  )) {
    output.push(chunk);
  }
  return Buffer.concat(output).toString('utf8');
};

const sliceToText = async (
  chunks: Uint8Array[],
  options: { offset?: number; limit?: number }
): Promise<string> => {
  const output: Uint8Array[] = [];
  for await (const chunk of sliceLinesFromStream(
    (async function* () {
      for (const chunk of chunks) yield chunk;
    })(),
    options
  )) {
    output.push(chunk);
  }
  return Buffer.concat(output).toString('utf8');
};

const streamOf = (text: string, chunkSize: number): Uint8Array[] => {
  const bytes = Buffer.from(text, 'utf8');
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(bytes.subarray(i, i + chunkSize));
  }
  return chunks;
};

describe('sliceLinesFromStream', () => {
  it('passes the stream through untouched without options', async () => {
    expect(await collect(streamOf('a\nb\nc', 2))).toBe('a\nb\nc');
  });

  it('slices a 1-based line window across chunk boundaries', async () => {
    const chunks = streamOf('l1\nl2\nl3\nl4\nl5', 3);

    expect(await sliceToText(chunks, { offset: 2, limit: 2 })).toBe('l2\nl3');
    expect(await sliceToText(chunks, { offset: 3 })).toBe('l3\nl4\nl5');
    expect(await sliceToText(chunks, { limit: 2 })).toBe('l1\nl2');
  });

  it('returns nothing when the offset is past EOF', async () => {
    expect(await sliceToText(streamOf('only\n', 64), { offset: 5 })).toBe('');
  });

  it('stops consuming once the byte cap is reached', async () => {
    let pulled = 0;
    const source = (async function* () {
      for (let i = 0; i < 100; i += 1) {
        pulled += 1;
        yield Buffer.alloc(16 * 1024, 'a');
      }
    })();
    for await (const _chunk of sliceLinesFromStream(source, { offset: 1, limit: 10 })) {
      // drain
    }
    expect(pulled).toBeLessThan(10);
    expect(STREAM_LINE_SLICE_MAX_BYTES).toBe(50 * 1024);
  });
});

describe('file mode boundary helpers', () => {
  it('round-trips POSIX bitmasks through provider octal digits', () => {
    for (const [posixMode, providerMode] of [
      [0o644, 644],
      [0o755, 755],
      [0o4755, 4755]
    ] as const) {
      expect(posixModeToOctalNumber(posixMode)).toBe(providerMode);
      expect(octalNumberToPosixMode(providerMode)).toBe(posixMode);
    }
  });

  it('rejects invalid mode values at the provider boundary', () => {
    for (const mode of [-1, 0o10000, 1.5]) {
      expect(() => posixModeToOctalNumber(mode)).toThrow(TypeError);
    }
    for (const mode of [-1, 888, 64.4]) {
      expect(() => octalNumberToPosixMode(mode)).toThrow(TypeError);
    }
  });

  it('normalizes browser and text payloads at the provider boundary', async () => {
    const expected = new TextEncoder().encode('hello');

    await expect(fileDataToUint8Array('hello')).resolves.toEqual(expected);
    await expect(fileDataToUint8Array(new Blob(['hello']))).resolves.toEqual(expected);
  });
});

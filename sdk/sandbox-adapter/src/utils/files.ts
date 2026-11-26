import type { FileWriteEntry } from '../types';
import type { FileStreamReadOptions } from '../contracts/filesystem';

/**
 * Check structurally if the given data is a ReadableStream.
 */
export function isReadableStreamData(data: unknown): data is ReadableStream<Uint8Array> {
  return (
    typeof data === 'object' &&
    data !== null &&
    typeof (data as ReadableStream<Uint8Array>).getReader === 'function'
  );
}

/**
 * Compute the caller-visible byte length without buffering stream inputs.
 */
export function getFileDataByteLength(data: FileWriteEntry['data']): number {
  if (typeof data === 'string') {
    return new TextEncoder().encode(data).byteLength;
  }
  if (data instanceof Uint8Array) {
    return data.byteLength;
  }
  if (data instanceof ArrayBuffer) {
    return data.byteLength;
  }
  if (data instanceof Blob) {
    return data.size;
  }
  return 0;
}

/**
 * Normalize an in-memory file payload into bytes. Stream payloads must stay on a streaming path.
 */
export async function fileDataToUint8Array(
  data: Exclude<FileWriteEntry['data'], ReadableStream<Uint8Array>>
): Promise<Uint8Array> {
  if (typeof data === 'string') {
    return new TextEncoder().encode(data);
  }
  if (data instanceof Uint8Array) {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (data instanceof Blob) {
    const arrayBuffer = await data.arrayBuffer();
    return new Uint8Array(arrayBuffer);
  }
  throw new TypeError('Unsupported file data type');
}

/** Convert the public POSIX bitmask form (`0o644`) to provider octal digits (`644`). */
export function posixModeToOctalNumber(mode: number): number {
  if (!Number.isSafeInteger(mode) || mode < 0 || mode > 0o7777) {
    throw new TypeError(`Invalid POSIX file mode: ${String(mode)}`);
  }
  return Number.parseInt(mode.toString(8), 10);
}

/** Convert provider octal digits (`644`) to the public POSIX bitmask form (`0o644`). */
export function octalNumberToPosixMode(mode: number): number {
  if (!Number.isSafeInteger(mode) || mode < 0 || !/^[0-7]+$/.test(String(mode))) {
    throw new TypeError(`Invalid provider file mode: ${String(mode)}`);
  }
  return Number.parseInt(String(mode), 8);
}

/**
 * Upper bound for the bytes buffered while slicing a line range client-side.
 * Mirrors the service-layer `SANDBOX_TOOL_MAX_BYTES` so a provider that cannot seek
 * never buffers an unbounded file just to honour `offset`/`limit`.
 */
export const STREAM_LINE_SLICE_MAX_BYTES = 50 * 1024;

const NEWLINE = 0x0a;

/**
 * Apply a 1-based line window to an async byte stream.
 *
 * Used by providers whose native download API has no `offset`/`limit` (e.g. Sealos
 * DevBox, command-polyfill adapters). The source is consumed only until the requested
 * lines are complete or {@link STREAM_LINE_SLICE_MAX_BYTES} is reached, so buffering is
 * bounded. Without options the stream is passed through untouched.
 */
export async function* sliceLinesFromStream(
  source: AsyncIterable<Uint8Array>,
  options?: FileStreamReadOptions
): AsyncIterable<Uint8Array> {
  if (options?.offset === undefined && options?.limit === undefined) {
    yield* source;
    return;
  }

  const startLine = Math.max(1, Math.floor(options.offset ?? 1));
  const limit = options.limit === undefined ? undefined : Math.max(1, Math.floor(options.limit));
  // Lines are terminated by '\n'; to know that line N ended we need N newlines.
  const requiredNewlines = limit === undefined ? undefined : startLine - 1 + limit;

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let newlines = 0;

  for await (const chunk of source) {
    if (!chunk || chunk.byteLength === 0) continue;
    chunks.push(chunk);
    totalBytes += chunk.byteLength;

    if (requiredNewlines !== undefined) {
      let complete = false;
      for (let i = 0; i < chunk.byteLength; i += 1) {
        if (chunk[i] === NEWLINE) {
          newlines += 1;
          if (newlines >= requiredNewlines) {
            complete = true;
            break;
          }
        }
      }
      if (complete) break;
    }
    if (totalBytes >= STREAM_LINE_SLICE_MAX_BYTES) break;
  }

  const buffer = Buffer.concat(chunks, totalBytes);

  let startOffset = 0;
  if (startLine > 1) {
    let seen = 0;
    for (let i = 0; i < buffer.length; i += 1) {
      if (buffer[i] === NEWLINE) {
        seen += 1;
        if (seen === startLine - 1) {
          startOffset = i + 1;
          break;
        }
      }
    }
    if (seen < startLine - 1) return;
  }

  let endOffset = buffer.length;
  if (limit !== undefined) {
    let seen = 0;
    for (let i = startOffset; i < buffer.length; i += 1) {
      if (buffer[i] === NEWLINE) {
        seen += 1;
        if (seen === limit) {
          endOffset = i;
          break;
        }
      }
    }
  }

  if (endOffset > startOffset) {
    yield buffer.subarray(startOffset, endOffset);
  }
}

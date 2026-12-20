import type { CapturedBody } from "@traceback/shared";

const TEXTUAL_TYPE =
  /^(text\/|application\/(json|[\w.+-]+\+json|xml|[\w.+-]+\+xml|javascript|x-www-form-urlencoded|graphql|x-ndjson))/i;

const strictDecoder = new TextDecoder("utf-8", { fatal: true });
const lenientDecoder = new TextDecoder("utf-8", { fatal: false });

export function isTextualContentType(contentType: string | null): boolean {
  return contentType !== null && TEXTUAL_TYPE.test(contentType.trim());
}

export function isJsonContentType(contentType: string | null): boolean {
  return contentType !== null && /^application\/(json|[\w.+-]+\+json)/i.test(contentType.trim());
}

/**
 * Turns raw body bytes into a storable CapturedBody.
 *
 * @param bytes      the bytes that were kept (at most `limit`)
 * @param totalSize  the full size of the body, which may be larger than `bytes`
 * @param limit      maximum number of bytes to store
 *
 * Bodies that are not valid UTF-8 (images, compressed payloads...) are not
 * stored; only their size is kept.
 */
export function captureBody(
  bytes: Uint8Array,
  totalSize: number,
  contentType: string | null,
  limit: number,
): CapturedBody {
  if (totalSize === 0) {
    return { content: null, encoding: "none", size: 0, truncated: false, contentType };
  }
  const kept = bytes.length > limit ? bytes.subarray(0, limit) : bytes;
  const truncated = totalSize > kept.length;
  let content: string;
  try {
    content = strictDecoder.decode(kept);
  } catch {
    // A truncated body may end in the middle of a multi-byte character; that is
    // fine for textual content, but anything else that fails to decode is binary.
    if (!truncated || !isTextualContentType(contentType)) {
      return { content: null, encoding: "omitted", size: totalSize, truncated: false, contentType };
    }
    content = lenientDecoder.decode(kept).replace(/\uFFFD+$/, "");
  }
  return { content, encoding: "utf8", size: totalSize, truncated, contentType };
}

/**
 * Collects chunks up to `limit` bytes while counting the full size, so large
 * bodies never use more than `limit` bytes of memory.
 */
export class BoundedBuffer {
  private readonly chunks: Buffer[] = [];
  private kept = 0;
  size = 0;

  constructor(private readonly limit: number) {}

  push(chunk: Buffer): void {
    this.size += chunk.length;
    if (this.kept >= this.limit) return;
    const room = this.limit - this.kept;
    const part = chunk.length > room ? chunk.subarray(0, room) : chunk;
    this.chunks.push(part);
    this.kept += part.length;
  }

  bytes(): Buffer {
    return Buffer.concat(this.chunks, this.kept);
  }
}

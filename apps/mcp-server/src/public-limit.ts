const MAX_BODY_BYTES = 16_384;

const refuse = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message } },
    { status, headers: { "cache-control": "no-store", ...headers } },
  );

/**
 * What the anonymous /mcp accepts: a bounded body and a bounded rate per
 * address. Returns the request to serve, or the refusal. Everything behind it
 * is public and read-only, so a limiter that is missing or failing lets the
 * request through.
 */
export async function publicRequest(
  request: Request,
  limiter: RateLimit | undefined,
): Promise<Request | Response> {
  if (request.method === "OPTIONS") return request;
  const key = request.headers.get("cf-connecting-ip") ?? "unknown";
  const allowed = await limiter?.limit({ key }).then(
    ({ success }) => success,
    () => true,
  );
  if (allowed === false) return refuse(429, "Rate limit exceeded", { "retry-after": "60" });

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES)
    return refuse(413, "Request body too large");
  if (!request.body) return request;
  // The header is optional and only a claim; count what actually arrives.
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) return refuse(413, "Request body too large");
    chunks.push(chunk);
  }
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: new Blob(chunks as BlobPart[]),
  });
}

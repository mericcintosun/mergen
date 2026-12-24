/** A file did not come. That says something about the connection, and nothing about the device. */
export class NotArrived extends Error {}

/**
 * Fetches a file of the prover for the worker (worker.ts), and says so whenever a piece of it
 * has arrived. The page waits as long as pieces arrive (browser.ts), so that a slow connection
 * is not taken for a dead one.
 */
export async function fetched(url: string, arrived: () => void): Promise<Uint8Array<ArrayBuffer>> {
  try {
    return await get(url, arrived);
  } catch (cause) {
    if (cause instanceof NotArrived) throw cause;
    throw new NotArrived("A file of the prover did not arrive.", { cause });
  }
}

async function get(url: string, arrived: () => void): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok)
    throw new NotArrived(`A file of the prover did not arrive: ${response.status}.`);
  const pieces = response.body?.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(piece, to) {
        arrived();
        to.enqueue(piece);
      },
    }),
  );
  return new Uint8Array(await new Response(pieces ?? null).arrayBuffer());
}

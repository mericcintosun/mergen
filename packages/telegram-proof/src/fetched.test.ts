/** How a file of the prover is fetched, with a pretend server. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotArrived, fetched } from "./fetched.ts";

/** A server that sends these pieces, one at a time. */
function serve(pieces: number[][], status = 200) {
  const body = new ReadableStream<Uint8Array>({
    pull(to) {
      const piece = pieces.shift();
      if (piece) to.enqueue(Uint8Array.from(piece));
      else to.close();
    },
  });
  const fetch = vi.fn<(url: string) => Promise<Response>>(
    async () => new Response(body, { status }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("a file of the prover", () => {
  it("comes whole, and every piece of it is told", async () => {
    const fetch = serve([[1, 2, 3], [4], [5, 6]]);
    const arrived = vi.fn();
    const file = await fetched("/files/points.dat", arrived);
    expect([...file]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(arrived).toHaveBeenCalledTimes(3);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/files/points.dat");
  });

  it("is told piece by piece while it still arrives", async () => {
    let send!: (piece: number[] | null) => void;
    const body = new ReadableStream<Uint8Array>({
      start(to) {
        send = (piece) => (piece ? to.enqueue(Uint8Array.from(piece)) : to.close());
      },
    });
    vi.stubGlobal("fetch", async () => new Response(body));
    const arrived = vi.fn();
    const file = fetched("/files/points.dat", arrived);
    send([7]);
    await vi.waitFor(() => expect(arrived).toHaveBeenCalledTimes(1));
    send([8, 9]);
    await vi.waitFor(() => expect(arrived).toHaveBeenCalledTimes(2));
    send(null);
    expect([...(await file)]).toEqual([7, 8, 9]);
  });

  it("that is empty is no error", async () => {
    serve([]);
    const arrived = vi.fn();
    await expect(fetched("/files/empty", arrived)).resolves.toHaveLength(0);
    expect(arrived).not.toHaveBeenCalled();
  });

  it("that does not come, or breaks off, is the connection's fault and says so", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(fetched("/files/points.dat", vi.fn())).rejects.toBeInstanceOf(NotArrived);

    const broken = new ReadableStream<Uint8Array>({
      start(to) {
        to.enqueue(Uint8Array.from([1]));
        to.error(new TypeError("network error"));
      },
    });
    vi.stubGlobal("fetch", async () => new Response(broken));
    await expect(fetched("/files/points.dat", vi.fn())).rejects.toBeInstanceOf(NotArrived);
  });

  it("that the server does not have is an error with the status, and no address", async () => {
    serve([[1]], 404);
    await expect(fetched("/files/points.dat", vi.fn())).rejects.toThrow(
      /^A file of the prover did not arrive: 404\.$/,
    );
  });
});

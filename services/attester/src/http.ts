import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import type { Settings } from "./settings";

/** Pieces that every group of routes uses. */

export type AppEnv = { Bindings: Settings };

/** For browsers on any site, and kept by no cache unless a route says otherwise. */
export const COMMON_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
};

/** The answer whenever this service cannot answer. It never says why: the reason may be data. */
export const UNAVAILABLE = { error: "unavailable", status: "unavailable" } as const;
export const NOT_FOUND = { error: "not_found" } as const;
export const INVALID_REQUEST = { error: "invalid_request" } as const;

export const rateLimited = (retryAfter: number) => ({ error: "rate_limited", retryAfter }) as const;

/** The address of an account (G...), which can sign a message and hold test money. */
export const accountSchema = z.string().refine((s) => StrKey.isValidEd25519PublicKey(s));

/** The wallet that will own a number: an account, or a contract account (C...). */
export const ownerSchema = z
  .string()
  .refine((s) => StrKey.isValidEd25519PublicKey(s) || StrKey.isValidContract(s));

/** The JSON body of a request, or undefined when it is not JSON. */
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

export const iso = (ms: number): string => new Date(ms).toISOString();
export const unixNow = (): number => Math.floor(Date.now() / 1000);

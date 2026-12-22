// Once: a user in Gaian's sandbox who may pay in Brazil. Gaian asks every payer for KYC, and in
// the sandbox it takes test data, so this sends made-up details and no document.
//
//   node setup.mjs
//
// The user's id goes into gaian-user.json next to this file. spend.mjs runs this by itself when
// that file is missing. Exit codes: 0 done, 1 failed, 2 not set up (no .env).

import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  GaianError,
  explainMissing,
  gaianClient,
  readConfig,
  readUser,
  saveUser,
} from "./gaian.mjs";

/** PIX QR codes are Brazilian, so the user needs Gaian's market for Brazil. */
export const MARKET = "BR";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Made-up KYC details. Email and ID have to differ between users of one key. */
function testKyc() {
  const tag = randomBytes(4).toString("hex");
  return {
    email: `mergen-example-${tag}@example.com`,
    firstName: "Test",
    lastName: "Payer",
    dateOfBirth: "1990-01-15",
    nationality: MARKET,
    type: "ID_CARD",
    nationalId: `TEST${tag.toUpperCase()}`,
    expiryDate: `${new Date().getUTCFullYear() + 5}-01-01`,
    addressLine1: "1 Test Street",
    city: "Sao Paulo",
    countryOfResidence: MARKET,
    occupation: "OCC12",
  };
}

async function marketOf(gaian, userId) {
  const { markets } = await gaian.markets(userId).catch((err) => {
    if (!(err instanceof GaianError && err.status === 404)) throw err;
    const next = "Delete gaian-user.json, and run this again.";
    throw new Error(`This key's sandbox does not know the user ${userId}. ${next}`, { cause: err });
  });
  return markets?.[MARKET] ?? { status: "NOT_STARTED" };
}

/**
 * The id of a sandbox user who may pay in Brazil: the saved one, or a new one. Throws when
 * Gaian refuses.
 */
export async function ensureUser(gaian, folder, log = console.log) {
  let saved = await readUser(folder);
  if (!saved) {
    const { userId } = await gaian.createUser();
    saved = { userId, market: MARKET };
    // Kept at once, so that a second run does not make a second user.
    await saveUser(folder, saved);
    log(`Made a user in Gaian's sandbox: ${userId}.`);
  }
  const { userId } = saved;
  let market = await marketOf(gaian, userId);
  if (market.status === "NOT_STARTED") {
    try {
      await gaian.submitKyc(userId, testKyc());
      log("Sent made-up KYC details for Brazil. The sandbox checks them, and nothing is real.");
    } catch (err) {
      // 409: details are on file already, from an earlier run. Then only wait.
      if (!(err instanceof GaianError && err.status === 409)) throw err;
    }
  }
  // The docs say a complete submission is approved within seconds.
  for (const until = Date.now() + 180_000; market.status !== "APPROVED";) {
    if (market.status === "REJECTED") {
      const why = market.rejectReason ?? market.action ?? "no reason given";
      throw new Error(
        `Gaian refused this user for Brazil (${why}). Delete gaian-user.json to start over.`,
      );
    }
    if (Date.now() > until) {
      const what = `Brazil is still ${market.status} for this user after 3 minutes.`;
      // Gaian's docs: "contact_support" means it has not opened the market for this user yet.
      // It is said only after the wait, because the market may open moments after the details.
      const next =
        market.action === "contact_support"
          ? "Gaian says to contact its support: it has not opened Brazil for this key."
          : "Run this again.";
      throw new Error(`${what} ${next}`);
    }
    await sleep(3000);
    market = await marketOf(gaian, userId);
  }
  log(`Gaian's sandbox user ${userId} may pay in Brazil.`);
  return userId;
}

// Run on its own: node setup.mjs. The path may go through a link, as /tmp does on a Mac.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = new URL("./", import.meta.url);
  const config = await readConfig(here);
  if (config.missing) {
    console.error(explainMissing(config.missing));
    process.exit(2);
  }
  try {
    await ensureUser(gaianClient(config), here);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

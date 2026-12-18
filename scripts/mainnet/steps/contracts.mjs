// Step 3: the directory and the pay contract. Both are the code that the demo runs on the test
// network, and nobody can change them afterwards: they have no admin.

import { CONTRACTS, assetsOn, builtCode, directoryArgs } from "../../lib/contracts.mjs";
import { payArgs, readDeployment, readPrice } from "../../lib/contracts.mjs";
import { UPLOAD_MARGIN, ledgerOf, sha256 } from "../../lib/ledger.mjs";
import { TESTNET } from "../../lib/settings.mjs";
import { stellar } from "../../lib/stellar.mjs";
import { say, stop } from "../session.mjs";

const { Keypair, Operation } = stellar;

/** What goes to the main network. The other contracts stay on the test network. */
const OURS = ["directory", "pay"];
/** The most that creating one contract may cost, in XLM, and that uploading its code may cost. */
export const CREATE_CAP = 0.2;
const UPLOAD_CAP = 25;

/**
 * The code to deploy, as `{ directory: { wasm, hash }, pay: { … } }`. Only code that is running
 * on the test network, in the demo, goes to the main network.
 */
export async function contractCode() {
  const demo = await readDeployment("demo");
  if (!demo)
    stop("contracts/deployments/demo.json is missing, so there is nothing to compare with.");
  const testnet = ledgerOf(TESTNET);
  const code = {};
  for (const name of OURS) {
    const wasm = await builtCode(name);
    if (!wasm) stop(`${CONTRACTS[name]} is not built here. Run \`pnpm contracts:build\` once.`);
    const hash = sha256(wasm);
    if ((await testnet.codeOf(demo[name]))?.hash !== hash) {
      stop(`the ${name} contract built here is not the one the demo runs. Build and test first.`);
    }
    code[name] = { wasm, hash };
  }
  return code;
}

/** What putting the code on the ledger costs, for the part that is not there yet, in XLM. */
export async function uploadsToDo({ ledger }, code) {
  const todo = [];
  for (const name of OURS) {
    const { wasm, hash } = code[name];
    if (await ledger.hasCode(hash)) continue;
    const operation = Operation.uploadContractWasm({ wasm });
    // A simulation needs an address, not an account with money: any will do.
    const cost = await ledger.cost(Keypair.random().publicKey(), operation, UPLOAD_MARGIN);
    // Said here, before any money is asked for. Step 3 would stop at the same limit, and by
    // then the money would be in the bank's account for nothing.
    if (cost > UPLOAD_CAP) {
      stop(
        `putting the ${name} code on the ledger costs ${cost.toFixed(1)} XLM now, more than the ` +
          `${UPLOAD_CAP} XLM that this tool allows for it. Nothing was spent. Storage has become ` +
          "dearer since scripts/mainnet/README.md was written: have the limit looked at first.",
      );
    }
    todo.push({ name, wasm, cost });
  }
  return todo;
}

export async function putContracts(session) {
  const { profile, ledger, core, vault } = session;
  const code = await contractCode();
  const uploads = await uploadsToDo(session, code);
  const cost = uploads.reduce((sum, upload) => sum + upload.cost, 2 * CREATE_CAP);
  const lookupKey = core.lookupKeyFromHex(vault.lookupSecret, vault.lookupKeyVersion);
  const assets = assetsOn(profile.passphrase, profile.usdc);
  // The pay contract asks this feed, so it has to answer before there is a contract.
  const price = await readPrice(ledger, profile.prices, "XLM");

  await session.agree(
    `Step 3 of 7: the contracts, on ${profile.title}`,
    [
      `The same code that runs on testnet: directory ${code.directory.hash.slice(0, 12)}…, pay ${code.pay.hash.slice(0, 12)}….`,
      "Nobody can change the code at these addresses afterwards, not even us.",
      `The directory is created with our own lookup key, version ${lookupKey.keyVersion}.`,
      `Prices come from Reflector: 1 XLM is $${(Number(price.dollars(10_000_000n)) / 1e7).toFixed(4)} now.`,
    ],
    `up to ${cost.toFixed(1)} XLM; a part of it is returned at once`,
  );

  for (const { name, wasm } of uploads) {
    say(`  Uploading the ${name} contract…`);
    await session.record(
      `upload the ${name} code`,
      await ledger.upload(vault.bank, wasm, UPLOAD_CAP),
    );
  }
  /** Creates a contract unless an earlier run did, and returns its address. */
  const create = async (name, values) => {
    if (session.state[name]) return session.state[name];
    say(`  Creating the ${name} contract…`);
    const { id, hash } = await ledger.create(vault.bank, code[name].hash, values, CREATE_CAP);
    await session.save({ [name]: id });
    await session.record(`create the ${name} contract`, hash);
    return id;
  };
  const directory = await create(
    "directory",
    directoryArgs({
      lookupKey: core.uncompressedPublicKey(lookupKey.publicKey),
      keyVersion: lookupKey.keyVersion,
    }),
  );
  const pay = await create("pay", payArgs({ directory, assets, oracle: profile.prices }));

  for (const [name, id] of Object.entries({ directory, pay })) {
    if ((await ledger.codeOf(id))?.hash !== code[name].hash) {
      stop(`the ${name} contract on the ledger does not run our code.`);
    }
  }
  // The same shape as the other files in contracts/deployments, with what is not there as null.
  await session.save({
    rpcUrl: profile.rpcUrls[0],
    directory,
    pay,
    mandate: null,
    onePerNumber: null,
    oracle: { prices: profile.prices },
    assets,
    attester: vault.attester.publicKey(),
    lookupKeyVersion: lookupKey.keyVersion,
    lookupPublicKey: core.publicKeyHex(lookupKey),
    deployedAt: new Date().toISOString(),
  });
  say(`  Done. ${profile.explorer}/contract/${directory}`);
}

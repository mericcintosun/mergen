// `pnpm mainnet status`: where things stand. It only reads.

import { askOnline } from "./host.mjs";
import { say } from "./session.mjs";
import { findNumber } from "./steps/link.mjs";

const LEDGER_SECONDS = 5;

export async function showStatus(session) {
  const { core, ledger, profile, state, tx } = session;
  say(`Where things stand on ${profile.title}`);
  if (!state.accounts) return say("  Nothing yet. Start with `pnpm mainnet`.");

  const line = (what, text) => say(`  ${what.padEnd(12)} ${text}`);
  const { sequence: latest } = await ledger.server.getLatestLedger();
  for (const name of ["directory", "pay"]) {
    const kept = state[name] && (await ledger.codeOf(state[name]));
    const days = kept ? Math.round(((kept.untilLedger - latest) * LEDGER_SECONDS) / 86_400) : 0;
    line(name, kept ? `${state[name]}  stored for about ${days} more days` : "not deployed");
  }
  if (state.sample) {
    const { number, identifier, pictures, expiresAt } = state.sample;
    const record = await findNumber(session, identifier);
    const now = record ? `linked until ${expiresAt.slice(0, 10)}, ${pictures}` : "not linked";
    line("number", `${core.formatGrouped(number)}: ${now}`);
  }
  if (state.host) {
    const { domain } = state.host;
    const found = profile.host ? await askOnline(domain, state.sample.number) : null;
    const answer = found ? (found.problem ?? `finds ${found.account ?? "nobody"}`) : "in process";
    line("host", `${domain}: ${answer}`);
  }
  for (const [who, address] of Object.entries(state.accounts)) {
    const balance = await ledger.balance(address);
    line(who, `${address}  ${balance === null ? "no account yet" : `${balance.toFixed(2)} XLM`}`);
  }
  if (state.walletPayment) say(`  paid by a wallet: ${tx(state.walletPayment.hash)}`);
  for (const { what, hash } of state.transactions ?? []) say(`  ${what}: ${tx(hash)}`);
}

# @mergen/cli

`mergen resolve <number>`: the Mergen lookup from a terminal. It wraps `resolvePhone` from [`@mergen/sdk`](../sdk/README.md) and never prints the number it was given.

It is a workspace package and is not published to npm.

## Use

Start `pnpm dev` first, then from the repository root:

```sh
pnpm --filter @mergen/cli build
node packages/cli/dist/cli.mjs resolve +447700900100 --pepper http://localhost:8793
```

For the sample number this prints (the address and the times are those of your own sample record):

```text
Found: G…
Lookup path: blind (the number was not sent)
Identifier: c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e (published test key)
Claimed: 2026-…  Expires: 2027-…
Record store: the directory contract on Stellar testnet
```

The last line says where the number service keeps its records. It reads `Record store: local stand-in (not on Stellar)` when the service was started without a contract.

| Option             | Meaning                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| `--attester <url>` | The number service. Default `http://localhost:8792`, the one `pnpm dev` starts.   |
| `--pepper <url>`   | The blind lookup service. When set, only a blinded point is sent, not the number. |
| `--json`           | Print the result as JSON. The number itself (`e164`) is left out of the output.   |
| `-h`, `--help`     | Print the usage text.                                                             |

| Exit code | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| 0         | A record was found. Also the exit code of `--help`.                        |
| 1         | Nobody has linked the number, its record has expired, or records disagree. |
| 2         | The input is not a possible phone number, or the command line is wrong.    |
| 3         | Too many lookups, or the service cannot be reached.                        |

With `--json` a found record looks like this:

```json
{
  "status": "found",
  "path": "blind",
  "record": {
    "identifier": "c50d6d5b11641d167c57a3626292628f5e37207e435ed033a44b56bc394aac2e",
    "owner": "G…",
    "source": "demo",
    "claimedAt": "2026-…",
    "ownerSince": "2026-…",
    "expiresAt": "2027-…",
    "store": "stellar",
    "identifierMode": "bls-test-key"
  },
  "destination": "G…"
}
```

## What it asks, and whom

The command asks the number service on both paths; it does not read the contract itself.

- With `--pepper`: one blinded point goes to the blind lookup service (`POST /v1/evaluate`), the answer is checked against the public test key, and the record is fetched by identifier (`GET /v1/records/:identifier`). The number never leaves the machine.
- Without `--pepper`: the number goes to the number service in a POST body (`POST /v1/lookup`).

## Test

```sh
pnpm --filter @mergen/cli test       # 4 tests
pnpm --filter @mergen/cli typecheck
```

The tests cover the output for both record stores, the exit codes, the usage text, and that neither the plain output nor the JSON contains the number.

# Security

Mergen is a prototype on **Stellar testnet**. It uses test money, throwaway keys and made-up demo numbers. The contracts are not audited. The maintainers can put them, with one made-up number, on the main network by hand ([scripts/mainnet](scripts/mainnet/README.md)); nobody else should use any part of this repository with real funds, and nobody should use it with a real person's phone number.

Only the `main` branch is maintained.

## Reporting a problem

Use GitHub's private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainers can read the report.

Please do not open a public issue for something that could be used against a person or against the testnet deployment.

A useful report says what you did, what happened, what you expected instead, and how to repeat it: a command, a request, or a transaction on testnet.

## In scope

- **The contracts** ([contracts](contracts/README.md)). Creating, changing or removing a record without the authorizations the directory requires. Making `resolve` return a record that has expired, was revoked, or belongs to an attester the reader did not list. Making `pay` move money when one of its checks should have failed.
- **The SDK and the core package** ([packages/sdk](packages/sdk/README.md), [packages/core](packages/core/README.md)). Accepting a blind evaluation that does not verify against the public key. Accepting a voucher made for another owner, number or contract. Accepting a wallet's answer that is a different transaction, or a signature from another account or network.
- **The three services** ([services](services)). A phone number, an identifier or a key that this code writes to a log. The attester key in any answer. A miss on the wallet address service that can be told apart from another miss. A redirect.
- **The web app** ([apps/web](apps/web/README.md)). A phone number in a URL, a page title, browser storage or a cookie. A key made in the browser that leaves memory. Markup or script that runs from a payment's note or from any other outside input.
- **The repository.** A secret that was committed.

## Known limits

These are stated in the [README](README.md#privacy-and-security-notes) and are not treated as vulnerabilities.

- The lookup key is a published test key, so anyone can compute the identifier of any number.
- Anyone who knows a number can find the wallet linked to it. That is what the product does.
- The number service signs a voucher for any address that asks, because demo numbers belong to nobody.
- Rate limits are kept in each instance's memory. They reset when an instance restarts, including a cold start on a host, and they are not shared between instances.
- A payment's note is public: it is part of the payment.
- A wallet that uses the standard address lookup (SEP-0002) sends the number in the query string of a GET, because the standard defines the lookup that way. No service of this project writes it to a log. On a hosted deployment the host keeps its own request log for the function, and that log can hold the number. The app's own check after an unlink uses a POST with the number in the body.
- Contract storage on Stellar has a lifetime, and testnet itself is reset from time to time.

## Out of scope

- Load or denial-of-service tests against the deployment, against Stellar testnet services (Friendbot, Horizon, Soroban RPC), or against anyone else's systems.
- Problems that need a device, a browser or a wallet extension that is already compromised.
- A flaw in a dependency with no way to use it through this code. Please report that to the dependency.

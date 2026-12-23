# Changelog

## 0.3.0 (not released yet)

No change. The five packages always have the same version.

## 0.2.3

No change. The five packages always have the same version.

## 0.2.2

No change. The five packages always have the same version.

## 0.2.1

No change in the code.

- The README shows its warning as a plain quote, so that npm shows it too, and says that the package is ES modules only.

## 0.2.0

The first version.

- A Stellar account whose key is worked out from a passkey each time it is needed, so nothing is stored.
- Sessions of up to five minutes, sealed texts for the device's storage, and adapters for `@mergenpay/sdk` and for wallet kits (SEP-43).
- `@mergenpay/passkey/support`: whether passkeys work here and what the device calls them, in a file small enough for the first script of a page.
- `@mergenpay/passkey/smart`: a smart wallet with the same passkey, for passkeys that give no secret.
  - `createSmartWallet` takes over a contract that is already at the passkey's address only when it obeys this passkey's own key; otherwise it ends in `not_found`.
  - `openSmartWallet` asks the passkey for a signature and not for its secret.
  - Code with no known way to check a signature is refused before anybody is asked.

# Changelog

## 0.2.0

The first version.

- A Stellar account whose key is worked out from a passkey each time it is needed, so nothing is stored.
- Sessions of up to five minutes, sealed texts for the device's storage, and adapters for `@mergenpay/sdk` and for wallet kits (SEP-43).
- `@mergenpay/passkey/support`: whether passkeys work here and what the device calls them, in a file small enough for the first script of a page.
- `@mergenpay/passkey/smart`: a smart wallet with the same passkey, for passkeys that give no secret.

## What changes

<!-- One or two sentences: what is different for the user or the caller, and why. -->

## How it was checked

- [ ] `pnpm exec prettier --check .`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`
- [ ] Contracts changed: `cargo fmt`, `cargo clippy` and `cargo test` in `contracts/`
- [ ] User-facing or payment change: `pnpm --filter @mergenpay/web e2e` against `pnpm dev`

## Rules kept ([AGENTS.md](https://github.com/mericcintosun/mergen/blob/main/AGENTS.md))

- [ ] No technical word, address or hash in the interface
- [ ] No phone number in a URL, a title, storage or a log
- [ ] Docs and comments claim only what the code now does

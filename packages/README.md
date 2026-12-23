# The packages

What other apps use of Mergen. All five have the same version and work on Stellar's test network without any settings. How to use them: [the integration guide](../docs/INTEGRATE.md).

| Package                         | What it is                                                                             | Needs                                                 |
| ------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| [`@mergenpay/sdk`](sdk)         | Pay a phone number, look one up, link, move and unlink it, standing orders, budgets    | `@stellar/stellar-sdk` 17.5, as a peer                |
| [`@mergenpay/core`](core)       | The rules all parts share: number formats, the blind lookup, identifiers, the pictures | Nothing of Stellar                                    |
| [`@mergenpay/passkey`](passkey) | A Stellar account that opens with a passkey                                            | A browser, and `@stellar/stellar-sdk` 17.5, as a peer |
| [`@mergenpay/cli`](cli)         | `npx @mergenpay/cli find +447700900100`                                                | Node 22.12                                            |
| [`@mergenpay/mcp`](mcp)         | Lets an AI assistant pay the people you name, up to a limit                            | Node 22.12                                            |

`mergen` without the `@` is somebody else's package on npm. Never write `npx mergen`.

[telegram-proof](telegram-proof) makes the proof for [a real phone number](../docs/INTEGRATE.md#real-phone-numbers), in a browser and in Node. It is private and has no version yet: it is not on npm, and it is used from this repository only.

## Check them the way npm users get them

```sh
node examples/run.mjs --check     # packs them, installs them into each example, builds what has a build
node examples/run.mjs --lint      # files, entry points and types of the packed packages
```

The packages are ES modules only, so the type check runs with `--profile esm-only`.

## Release

A published version can never be replaced, so a maintainer decides about every release.

1. Give the five packages the same new version, and write it up in each `CHANGELOG.md`.
2. On GitHub, run the workflow "Release the packages" on `main`. It is a dry run unless you untick the box: read the list of files, then run it again without the box. It leaves out every package whose version is on npm already, and it refuses to publish from any other branch. If a run stops half way, use "Re-run failed jobs" on that run, so that all five come from one commit.
3. Tag the commit that went out, such as `v0.3.0`, push the tag, and write the release on GitHub.

Once npm has been told about that workflow (step 4 below, [trusted publishing](https://docs.npmjs.com/trusted-publishers)), a release needs no token, and npm shows that a package was built from this repository. Version 0.2.0 went out by hand and has no such mark. Version 0.2.1, on 20 December 2026, was the first from the workflow, and has it.

### The first time

Version 0.2.0 of every package went out this way on 19 December 2026, and step 4 was done on 20 December. Nothing of this list is left to do; it stays here for a package that is new.

npm can trust a workflow only for a package that exists. So the first version goes out by hand, from a clean checkout of `main`:

1. Make an account on npmjs.com, turn on two-factor login, and create the free organisation `mergenpay` there (the packages are published under its name, `@mergenpay`).
2. Log in on your machine: `npm login`.
3. Look at what would be published, then publish it. npm asks for your second factor.

   ```sh
   pnpm install
   pnpm -r --filter './packages/*' build
   pnpm -r --filter './packages/*' publish --access public --dry-run
   pnpm -r --filter './packages/*' publish --access public
   ```

4. Tell npm about the workflow, once for each package (npm 11.15 or newer). On npm's page, choose not to be asked again for 5 minutes:

   ```sh
   for name in core sdk passkey cli mcp; do
     npm trust github @mergenpay/$name --repo mericcintosun/mergen --file release.yml --allow-publish --yes
     sleep 2
   done
   ```

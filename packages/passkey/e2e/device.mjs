// A passkey device inside Chromium, for tests: it makes real passkeys in memory and always
// recognises the person. It belongs to one page and is gone when that page is closed, so a
// test "closes the page" by leaving it for about:blank and coming back.

/**
 * @param {import("@playwright/test").Page} page
 * @param {{ givesSecret?: boolean }} [options] givesSecret: false is a provider without PRF
 */
export async function addPasskeyDevice(page, { givesSecret = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      ctap2Version: "ctap2_1",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: givesSecret,
    },
  });
  return {
    /** The person deletes every passkey of this device. */
    deletePasskeys: () => cdp.send("WebAuthn.clearCredentials", { authenticatorId }),
    /** How many passkeys it holds. */
    count: async () =>
      (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length,
  };
}

/** Opens the test page, or comes back to it, and waits until the package has loaded. */
export async function visit(page, url) {
  await page.goto(url);
  await page.waitForFunction(() => document.title === "ready");
}

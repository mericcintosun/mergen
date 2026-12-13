/**
 * Cloudflare Workers entry: the app, and the Durable Object that stands in for the directory
 * contract when none is configured. The app itself (app.ts) does not depend on Workers.
 */
export { RecordStore } from "./record-store";
export { default } from "./app";

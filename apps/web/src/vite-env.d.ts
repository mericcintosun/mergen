/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `demo` for the public site; anything else builds against the sandbox contracts. */
  readonly VITE_MERGEN_DEPLOYMENT?: string;
  readonly VITE_ATTESTER_URL?: string;
  /** An empty string switches the blind lookup off. */
  readonly VITE_PEPPER_URL?: string;
  readonly VITE_BRIDGE_URL?: string;
  readonly VITE_FEDERATION_DOMAIN?: string;
  readonly VITE_HORIZON_URL?: string;
  readonly VITE_FRIENDBOT_URL?: string;
  readonly VITE_EXPLORER_URL?: string;
  /** The address whose links the app accepts from that contract. */
  readonly VITE_DIRECTORY_ATTESTER?: string;
  readonly VITE_RPC_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

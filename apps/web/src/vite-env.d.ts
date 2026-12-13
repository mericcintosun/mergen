/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_ATTESTER_URL?: string;
  /** An empty string switches the blind lookup off. */
  readonly VITE_PEPPER_URL?: string;
  readonly VITE_BRIDGE_URL?: string;
  readonly VITE_FEDERATION_DOMAIN?: string;
  readonly VITE_HORIZON_URL?: string;
  readonly VITE_FRIENDBOT_URL?: string;
  readonly VITE_EXPLORER_URL?: string;
  /** The directory contract on Stellar testnet. Set together with VITE_DIRECTORY_ATTESTER. */
  readonly VITE_DIRECTORY_CONTRACT_ID?: string;
  /** The address whose links the app accepts from that contract. */
  readonly VITE_DIRECTORY_ATTESTER?: string;
  readonly VITE_RPC_URL?: string;
  /** Public source repository URL; the menu item is disabled while it is empty. */
  readonly VITE_SOURCE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

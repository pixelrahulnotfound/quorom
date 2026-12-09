/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_QUORUM_API_URL?: string;
  readonly VITE_QUORUM_TENANT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

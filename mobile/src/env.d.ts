/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** The server the app plays against, for a build that is not the released one: https://localhost:3443. */
  readonly VITE_API_ORIGIN?: string;
}

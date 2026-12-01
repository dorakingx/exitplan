import { Buffer } from "buffer";
// Solana libraries expect a global Buffer in the browser.
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer ??= Buffer;

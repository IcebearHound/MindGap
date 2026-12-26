/** Reliable, ordered binary messages. Callers serialize sends, 1–16,384 bytes each. */
export interface Wire {
  send(data: Uint8Array): Promise<void>;
  subscribe(message: (bytes: Uint8Array) => void, closed: (reason?: string) => void): () => void;
  close(): void;
}

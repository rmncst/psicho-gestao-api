export type UniqueId = string;

export function newId(): UniqueId {
  return globalThis.crypto.randomUUID();
}

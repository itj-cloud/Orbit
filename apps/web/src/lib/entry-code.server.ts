import "server-only";
import { serverEnv } from "./env.server";
import { openEntryCode, sealEntryCode } from "./entry-code";

function keyFor(version: number): Buffer | null {
  const env = serverEnv();
  if (version === env.APP_ENCRYPTION_KEY_VERSION && env.APP_ENCRYPTION_KEY) {
    return Buffer.from(env.APP_ENCRYPTION_KEY, "base64");
  }
  if (version === env.APP_ENCRYPTION_KEY_VERSION - 1 && env.APP_ENCRYPTION_KEY_PREVIOUS) {
    return Buffer.from(env.APP_ENCRYPTION_KEY_PREVIOUS, "base64");
  }
  return null;
}

/** False when the server has no key set, so the screens can say entry codes are off. */
export function entryCodesEnabled(): boolean {
  return keyFor(serverEnv().APP_ENCRYPTION_KEY_VERSION) !== null;
}

export function sealForStorage(code: string, propertyId: string): { ciphertext: string; keyVersion: number } {
  const version = serverEnv().APP_ENCRYPTION_KEY_VERSION;
  const key = keyFor(version);
  if (!key) throw new Error("Entry codes are not set up on this server");
  return { ciphertext: sealEntryCode(code, key, propertyId), keyVersion: version };
}

export function openFromStorage(ciphertext: string, keyVersion: number, propertyId: string): string {
  const key = keyFor(keyVersion);
  if (!key) throw new Error("The key for this entry code is no longer available");
  return openEntryCode(ciphertext, key, propertyId);
}

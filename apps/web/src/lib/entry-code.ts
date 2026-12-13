import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Entry and gate codes are scrambled with AES-256-GCM before they reach the database.
 * Stored bytes: 12-byte nonce, 16-byte check tag, then the scrambled code. The property id is
 * bound in as extra data, so a code copied onto another property will not unscramble.
 */
export const MAX_ENTRY_CODE_LENGTH = 200;

export function sealEntryCode(code: string, key: Buffer, propertyId: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(propertyId, "utf8"));
  const body = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64");
}

export function openEntryCode(sealed: string, key: Buffer, propertyId: string): string {
  const bytes = Buffer.from(sealed, "base64");
  if (bytes.length < 29) throw new Error("Entry code is damaged");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(propertyId, "utf8"));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

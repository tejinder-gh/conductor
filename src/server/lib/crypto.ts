// src/server/lib/crypto.ts
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(scrypt);

const ENCRYPTION_ALGO = "aes-256-gcm";
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const SALT_LENGTH = 16;

function getMasterKey(): Buffer {
  const masterKey = process.env.ENCRYPTION_MASTER_KEY;
  if (!masterKey) {
    throw new Error("ENCRYPTION_MASTER_KEY not set in environment");
  }
  return Buffer.from(masterKey, "hex");
}

export async function encryptApiKey(plaintext: string): Promise<{ encryptedKey: string; iv: string }> {
  const masterKey = getMasterKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ENCRYPTION_ALGO, masterKey, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Store as: iv + encrypted + authTag (all base64)
  const combined = Buffer.concat([iv, encrypted, authTag]);
  return {
    encryptedKey: combined.toString("base64"),
    iv: iv.toString("base64"),
  };
}

export async function decryptApiKey(encryptedKey: string): Promise<string> {
  const masterKey = getMasterKey();
  const combined = Buffer.from(encryptedKey, "base64");

  if (combined.length < IV_LENGTH + 1 + 16) {
    throw new Error("Invalid encrypted key format");
  }

  const iv = combined.subarray(0, IV_LENGTH);
  const authTag = combined.subarray(combined.length - 16);
  const encrypted = combined.subarray(IV_LENGTH, combined.length - 16);

  const decipher = createDecipheriv(ENCRYPTION_ALGO, masterKey, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function generateMasterKey(): string {
  return randomBytes(KEY_LENGTH).toString("hex");
}
import {randomBytes, scrypt as _scrypt, timingSafeEqual} from "crypto";
import {promisify} from "util";

const scrypt = promisify(_scrypt);

// Hash format: scrypt:1:<saltBase64>:<hashBase64>
export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(16);
  const key = (await scrypt(plain, salt, 64)) as Buffer;
  return `scrypt:1:${salt.toString("base64")}:${Buffer.from(key).toString("base64")}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 4 || parts[0] !== "scrypt") return false;
  const version = parts[1];
  if (version !== "1") return false;
  const salt = Buffer.from(parts[2], "base64");
  const expected = Buffer.from(parts[3], "base64");
  const key = (await scrypt(plain, salt, expected.length)) as Buffer;
  return timingSafeEqual(Buffer.from(key), expected);
}

import crypto from "crypto";

const base64url = (buf: Buffer | string) =>
  (typeof buf === "string" ? Buffer.from(buf) : buf)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

const fromBase64url = (str: string) => Buffer.from(str.replace(/-/g, "+").replace(/_/g, "/"), "base64");

const secret = () => process.env.GROUP_ACCESS_SECRET || "dev-group-access-secret-change-me";

export type GroupAccessPayload = {
  eventId: string;
  performanceId: string;
  role: "participant";
  exp: number; // unix seconds
};

export function signGroupAccess(payload: Omit<GroupAccessPayload, "exp">, ttlSeconds = 600): string {
  const header = {alg: "HS256", typ: "JWT"};
  const now = Math.floor(Date.now() / 1000);
  const body: GroupAccessPayload = {...payload, exp: now + ttlSeconds};
  const token = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(body))}`;
  const sig = crypto.createHmac("sha256", secret()).update(token).digest();
  return `${token}.${base64url(sig)}`;
}

export function verifyGroupAccess(token: string): GroupAccessPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, b, s] = parts;
  const testSig = crypto.createHmac("sha256", secret()).update(`${h}.${b}`).digest();
  const sig = fromBase64url(s);
  if (!crypto.timingSafeEqual(testSig, sig)) return null;
  const payload = JSON.parse(fromBase64url(b).toString()) as GroupAccessPayload;
  if (payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

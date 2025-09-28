import crypto from "crypto";
import admin from "firebase-admin";
import {db} from "../app.js";
import {FIREBASE_COLLECTIONS} from "../constants/firebase.js";

// Reuse base64url helpers similar to token.service.ts
const base64url = (buf: Buffer | string) =>
  (typeof buf === "string" ? Buffer.from(buf) : buf)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

const fromBase64url = (str: string) => Buffer.from(str.replace(/-/g, "+").replace(/_/g, "/"), "base64");

// Env-backed configuration with sensible defaults for development
const sseSecret = () => process.env.SSE_TOKEN_SECRET || "dev-sse-token-secret-change-me";
const sseIssuer = () => process.env.SSE_TOKEN_ISS || "vpa-sse";
const sseTtlSec = () => Number(process.env.SSE_TOKEN_TTL_SEC || 600); // default 10 minutes
const sseIssueLimitPerMin = () => Number(process.env.SSE_TOKEN_ISSUE_LIMIT_PER_MIN || 6); // default 6/min

export type SseAccessPayload = {
  iss: string;   // issuer
  sub: string;   // uid
  aud: string;   // eventId
  jti: string;   // unique token id for revocation
  iat: number;   // issued at (unix seconds)
  exp: number;   // expiration (unix seconds)
};

export const generateJti = (): string => base64url(crypto.randomBytes(16));

export function signSseAccess(uid: string, eventId: string, ttlSeconds: number = sseTtlSec()): {token: string; payload: SseAccessPayload} {
  const header = {alg: "HS256", typ: "JWT"};
  const now = Math.floor(Date.now() / 1000);
  const body: SseAccessPayload = {
    iss: sseIssuer(),
    sub: uid,
    aud: eventId,
    jti: generateJti(),
    iat: now,
    exp: now + Math.max(1, Math.floor(ttlSeconds)),
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(body))}`;
  const sig = crypto.createHmac("sha256", sseSecret()).update(unsigned).digest();
  const token = `${unsigned}.${base64url(sig)}`;
  return {token, payload: body};
}

export function verifySseAccess(token: string): SseAccessPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [h, b, s] = parts;
    const computed = crypto.createHmac("sha256", sseSecret()).update(`${h}.${b}`).digest();
    const sig = fromBase64url(s);
    if (!crypto.timingSafeEqual(computed, sig)) return null;

    const payload = JSON.parse(fromBase64url(b).toString()) as SseAccessPayload;
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) return null;
    if (payload.iss !== sseIssuer()) return null;
    if (!payload.sub || !payload.aud || !payload.jti) return null;
    return payload;
  } catch {
    return null;
  }
}

// --- Revocation support ---
const revocationsCol = () => db.instance.collection(FIREBASE_COLLECTIONS.SSE_REVOCATIONS);

/**
 * Mark a token jti as revoked. The document will auto-expire around token exp (if TTL policy is configured).
 */
export async function revokeJti(jti: string, expUnixSeconds?: number): Promise<void> {
  const expiresAt = expUnixSeconds
    ? admin.firestore.Timestamp.fromMillis(expUnixSeconds * 1000)
    : admin.firestore.Timestamp.fromMillis(Date.now() + sseTtlSec() * 1000);
  await revocationsCol().doc(jti).set({
    jti,
    revokedAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt,
  }, {merge: true});
}

export async function isRevoked(jti: string): Promise<boolean> {
  const doc = await revocationsCol().doc(jti).get();
  return doc.exists;
}

// --- Simple per-minute rate limiting for token issuance ---
const issuesCol = () => db.instance.collection(FIREBASE_COLLECTIONS.SSE_TOKEN_ISSUE);

export type IssueRateResult = {allowed: boolean; remaining: number; resetAt: number};

export async function checkAndIncrementIssueRate(uid: string, eventId: string): Promise<IssueRateResult> {
  const limit = sseIssueLimitPerMin();
  const nowMs = Date.now();
  const minuteBucket = Math.floor(nowMs / 60000); // current minute
  const resetAt = (minuteBucket + 1) * 60; // unix seconds when bucket resets
  const docId = `${uid}_${eventId}_${minuteBucket}`;

  return await db.instance.runTransaction(async (tx) => {
    const ref = issuesCol().doc(docId);
    const snap = await tx.get(ref);
    if (!snap.exists) {
      tx.set(ref, {count: 1, uid, eventId, bucket: minuteBucket, createdAt: admin.firestore.FieldValue.serverTimestamp()}, {merge: true});
      return {allowed: true, remaining: Math.max(0, limit - 1), resetAt};
    }
    const data = snap.data() as {count?: number};
    const count = Number(data?.count || 0);
    if (count >= limit) {
      return {allowed: false, remaining: 0, resetAt};
    }
    tx.update(ref, {count: count + 1});
    return {allowed: true, remaining: Math.max(0, limit - (count + 1)), resetAt};
  });
}

// Expose config getters for other modules if needed
export const getSseConfig = () => ({
  issuer: sseIssuer(),
  ttlSec: sseTtlSec(),
  issueLimitPerMin: sseIssueLimitPerMin(),
});

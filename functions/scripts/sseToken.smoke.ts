// scripts/sseToken.smoke.ts
// Quick smoke test for SSE token service. Run:
//   npx tsx scripts/sseToken.smoke.ts
// Requires: dev defaults or set env SSE_TOKEN_SECRET, optional TTL, ISS, ISSUE_LIMIT.

import dotenv from "dotenv";
dotenv.config();

import {signSseAccess, verifySseAccess, isRevoked, revokeJti, getSseConfig, checkAndIncrementIssueRate} from "../src/services/sseToken.service.js";

async function main() {
  const uid = "test-user-uid";
  const eventId = "test-event-id";

  console.log("SSE config:", getSseConfig());

  // Rate limit check
  const rate = await checkAndIncrementIssueRate(uid, eventId);
  console.log("Rate check:", rate);
  if (!rate.allowed) {
    console.error("Rate limit disallowed issuance. Try next minute.");
    return;
  }

  // Sign
  const {token, payload} = signSseAccess(uid, eventId);
  console.log("Signed token payload:", payload);

  // Verify
  const parsed = verifySseAccess(token);
  if (!parsed) throw new Error("verifySseAccess failed");
  console.log("Verified payload:", parsed);

  // Revocation
  const before = await isRevoked(parsed.jti);
  console.log("isRevoked before:", before);
  await revokeJti(parsed.jti, parsed.exp);
  const after = await isRevoked(parsed.jti);
  console.log("isRevoked after:", after);

  console.log("OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

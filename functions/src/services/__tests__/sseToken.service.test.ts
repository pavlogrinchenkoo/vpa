import {signSseAccess, verifySseAccess, getSseConfig} from "../../services/sseToken.service.js";

// Note: These tests do not cover Firestore-based revocation or rate limiting.
// They validate pure crypto and payload semantics.

describe("sseToken.service", () => {
  const uid = "u_123";
  const eventId = "e_456";

  test("signSseAccess + verifySseAccess happy path", () => {
    const {token} = signSseAccess(uid, eventId, 600);
    const verified = verifySseAccess(token);
    expect(verified).not.toBeNull();
    expect(verified!.sub).toBe(uid);
    expect(verified!.aud).toBe(eventId);
    expect(verified!.iss).toBe(getSseConfig().issuer);
    expect(verified!.jti).toHaveLength(22); // base64url(16 bytes) length is ~22
    expect(verified!.exp).toBeGreaterThan(verified!.iat);
  });

  test("verifySseAccess returns null on expired token", () => {
    jest.useFakeTimers();
    const {token, payload} = signSseAccess(uid, eventId, 1); // 1s TTL

    // Initially valid
    expect(verifySseAccess(token)).not.toBeNull();

    // Advance by 2 seconds so exp < now
    jest.advanceTimersByTime(2000);
    expect(verifySseAccess(token)).toBeNull();

    // Cleanup timers
    jest.useRealTimers();
    // Silence unused var
    expect(payload).toBeDefined();
  });
});

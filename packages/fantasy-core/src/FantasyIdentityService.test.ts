import { describe, expect, it } from "vitest";
import { FantasyIdentityService, type FantasyIdentityRepository, type FantasyUserRecord } from "./index";

process.env.FANTASY_JWT_SECRET = "test-secret-with-enough-entropy";

function repository(): FantasyIdentityRepository {
  const users: FantasyUserRecord[] = [];
  return {
    findUserById: async (id) => users.find((user) => user.id === id) || null,
    findUserByEmail: async (email) => users.find((user) => user.email === email) || null,
    createUser: async (data) => {
      const now = new Date();
      const user = { id: "user-1", ...data, createdAt: now, updatedAt: now };
      users.push(user);
      return user;
    },
    updateUser: async (id, data) => {
      const user = users.find((item) => item.id === id)!;
      Object.assign(user, data);
      return user;
    },
    createPasswordReset: async () => undefined,
    consumePasswordReset: async () => true,
    getFeatureAssignments: async () => [],
    getOnboarding: async () => null,
    upsertOnboarding: async () => ({ version: 1, status: "not_started", currentStep: "welcome", startedAt: null, completedAt: null }),
    createAudit: async () => undefined,
  };
}

function setup() {
  const sent: string[] = [];
  const service = new FantasyIdentityService(repository(), {
    sendPasswordReset: async () => undefined,
    sendRegistrationCode: async ({ code }) => { sent.push(code); },
  });
  return { service, sent };
}

const signup = { name: "Vale", email: "VALE@example.com", password: "jugadora10" };

describe("FantasyIdentityService", () => {
  it("creates the account only after the emailed code is confirmed", async () => {
    const { service, sent } = setup();
    const { pendingToken } = await service.requestRegistration(signup);
    const wrong = sent[0] === "100000" ? "100001" : "100000";
    await expect(service.confirmRegistration({ pendingToken, code: wrong })).rejects.toThrow("Código inválido");

    const result = await service.confirmRegistration({ pendingToken, code: sent[0]! });
    expect(result.user.email).toBe("vale@example.com");
    expect(await service.authenticate(result.token)).toMatchObject({ id: "user-1", name: "Vale" });
    await expect(service.confirmRegistration({ pendingToken, code: sent[0]! })).rejects.toThrow("ya está registrado");
  });

  it("rejects a tampered pending registration", async () => {
    const { service, sent } = setup();
    const { pendingToken } = await service.requestRegistration(signup);
    await expect(service.confirmRegistration({ pendingToken: `${pendingToken}x`, code: sent[0]! })).rejects.toThrow("Código inválido");
  });

  it("rejects weak passwords", async () => {
    const { service, sent } = setup();
    await expect(service.requestRegistration({ ...signup, password: "corta" })).rejects.toThrow("8 caracteres");
    expect(sent).toHaveLength(0);
  });
});

import type {
  FantasyFeatureAssignment,
  FantasyOnboardingChanges,
  FantasyIdentityRepository,
  FantasyOnboardingState,
  FantasyUserRecord,
} from "@lufa/fantasy-core";
import { getPrismaClient } from "@lufa/database/prisma";

const PASSWORD_RESET_MAX_ATTEMPTS = 5;

type OnboardingRecord = { version: number; status: string; currentStep: string; startedAt: Date | null; completedAt: Date | null };

function toOnboardingState(onboarding: OnboardingRecord): FantasyOnboardingState {
  return {
    version: onboarding.version,
    status: onboarding.status as FantasyOnboardingState["status"],
    currentStep: onboarding.currentStep as FantasyOnboardingState["currentStep"],
    startedAt: onboarding.startedAt?.toISOString() || null,
    completedAt: onboarding.completedAt?.toISOString() || null,
  };
}

export class PrismaFantasyIdentityRepository implements FantasyIdentityRepository {
  private get db() {
    return getPrismaClient();
  }

  findUserById(id: string): Promise<FantasyUserRecord | null> {
    return this.db.fantasyUser.findUnique({ where: { id } });
  }

  findUserByEmail(email: string): Promise<FantasyUserRecord | null> {
    return this.db.fantasyUser.findUnique({ where: { email } });
  }

  createUser(data: { name: string; email: string; passwordHash: string }): Promise<FantasyUserRecord> {
    return this.db.fantasyUser.create({ data: { ...data, onboarding: { create: {} } } });
  }

  updateUser(id: string, data: { name?: string; passwordHash?: string }): Promise<FantasyUserRecord> {
    return this.db.fantasyUser.update({ where: { id }, data });
  }

  async createPasswordReset(data: { userId: string; codeHash: string; expiresAt: Date }): Promise<void> {
    await this.db.$transaction([
      this.db.fantasyPasswordReset.updateMany({
        where: { userId: data.userId, consumedAt: null },
        data: { consumedAt: new Date() },
      }),
      this.db.fantasyPasswordReset.create({ data }),
    ]);
  }

  async consumePasswordReset(data: { userId: string; codeHash: string; now: Date }): Promise<boolean> {
    const open = { userId: data.userId, consumedAt: null, expiresAt: { gt: data.now } };
    // El intento se descuenta antes de comparar: así ni los pedidos en paralelo
    // pueden probar más de PASSWORD_RESET_MAX_ATTEMPTS códigos.
    const claimed = await this.db.fantasyPasswordReset.updateMany({
      where: { ...open, attempts: { lt: PASSWORD_RESET_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (claimed.count === 0) return false;
    const result = await this.db.fantasyPasswordReset.updateMany({
      where: { ...open, codeHash: data.codeHash },
      data: { consumedAt: data.now },
    });
    return result.count === 1;
  }

  getFeatureAssignments(userId: string): Promise<FantasyFeatureAssignment[]> {
    return this.db.fantasyFeatureAssignment.findMany({
      where: { userId },
      select: { key: true, enabled: true },
    });
  }

  async getOnboarding(userId: string): Promise<FantasyOnboardingState | null> {
    const onboarding = await this.db.fantasyOnboarding.findUnique({ where: { userId } });
    return onboarding ? toOnboardingState(onboarding) : null;
  }

  async upsertOnboarding(
    userId: string,
    changes: { update: FantasyOnboardingChanges; create: FantasyOnboardingChanges },
  ): Promise<FantasyOnboardingState> {
    const onboarding = await this.db.fantasyOnboarding.upsert({
      where: { userId },
      update: changes.update,
      create: { userId, ...changes.create },
    });
    return toOnboardingState(onboarding);
  }

  async createAudit(data: {
    actorId?: string;
    action: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.db.fantasyAuditLog.create({
      data: {
        action: data.action,
        ...(data.actorId ? { actor: { connect: { id: data.actorId } } } : {}),
        ...(data.metadata ? { metadata: JSON.parse(JSON.stringify(data.metadata)) } : {}),
      },
    });
  }
}

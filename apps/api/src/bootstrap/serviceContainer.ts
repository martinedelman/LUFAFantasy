import { countHit } from "@/lib/rateLimit";
import RepositoryContainer from "@lufa/database/repositories";
import { getAppEnvironment } from "@lufa/database/appEnvironment";
import { getDatabaseProvider } from "@lufa/database/databaseProvider";
import { getAuxiliaryRepository } from "@lufa/database/repositories/auxiliary";
import { getAnalyticsReportRepository, getReportingRepository } from "@lufa/database/repositories/reporting";
import { PrismaFantasyCompetitionRepository, PrismaFantasyIdentityRepository, PrismaFantasyPlayerRepository } from "@lufa/database/repositories/fantasy";
import { FantasyCompetitionService, FantasyIdentityService, FantasyPlayerService } from "@lufa/fantasy-core";
import { AuthService, McpOAuthService, OtpService, PasskeyService } from "@lufa/identity-institutional";
import { PrismaMcpAccessLog } from "@lufa/database/repositories/mcpAccessLog";
import { PrismaMcpOAuthRepository } from "@lufa/database/repositories/mcpOAuth";
import { PrismaPasskeyRepository } from "@lufa/database/repositories/passkeys";
import { PrismaTournamentFormatRepository } from "@lufa/database/repositories/tournamentFormat";
import { resolveMcpOAuthConfig } from "@/lib/mcpOAuthConfig";
import { resolvePasskeyConfig } from "@/lib/passkeyConfig";
import { CommerceService } from "@lufa/commerce";
import { PrismaCommerceRepository } from "@lufa/database/repositories/commerce";
import { BlobStorageService, EmailService, HandyPaymentProvider, PreApprovedPlayerNotificationService, type HandyEnvironment } from "@lufa/integrations";
import { AdminService, DashboardService, PlayerImportService, WeeklyDigestEmailService } from "@lufa/operations";
import {
  AnalyticsReportService,
  AnalyticsService,
  DivisionService,
  AdminAnalyticsService,
  GameEventCorrectionService,
  GameService,
  JudgeService,
  PlayerRankingService,
  PlayerService,
  StandingService,
  StatisticsService,
  TeamDefenseRankingService,
  TeamService,
  TournamentBracketService,
  TournamentService,
} from "@lufa/sports";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" })[character]!);
}

const divisionRepository = RepositoryContainer.getDivisionRepository();
const gameRepository = RepositoryContainer.getGameRepository();
const playerRepository = RepositoryContainer.getPlayerRepository();
const standingRepository = RepositoryContainer.getStandingRepository();
const teamRepository = RepositoryContainer.getTeamRepository();
const tournamentRepository = RepositoryContainer.getTournamentRepository();
const auxiliaryRepository = getAuxiliaryRepository();
const reportingRepository = getReportingRepository();
const userRepository = RepositoryContainer.getUserRepository();
const fileStorageRepository = RepositoryContainer.getFileStorageRepository();

const standingService = new StandingService(
  standingRepository,
  gameRepository,
  tournamentRepository,
  teamRepository,
);
// El formato "grupos + playoffs" sólo existe en PostgreSQL.
const tournamentBracketService = new TournamentBracketService(
  gameRepository,
  new PrismaTournamentFormatRepository(),
  standingService,
);
const gameService = new GameService(gameRepository, teamRepository, standingService, tournamentBracketService);
const playerService = new PlayerService(playerRepository, teamRepository);
const teamService = new TeamService(teamRepository, divisionRepository);
const divisionService = new DivisionService(divisionRepository, tournamentRepository);
const emailService = new EmailService(countHit);
const fantasyIdentityService = new FantasyIdentityService(new PrismaFantasyIdentityRepository(), {
  async sendRegistrationCode({ to, name, code, expiresInMinutes }) {
    await emailService.send({
      to,
      critical: true,
      subject: "Tu código para crear tu cuenta en Fantasy Flag Uruguay",
      text: `Hola ${name}. Tu código es ${code}. Vence en ${expiresInMinutes} minutos.`,
      html: `<div style="font-family:Arial,sans-serif;color:#101713;line-height:1.5"><p>Hola ${escapeHtml(name)},</p><h1 style="font-size:24px">Confirmá tu email</h1><p>Usá este código para terminar de crear tu cuenta:</p><p style="font-size:30px;letter-spacing:8px;font-weight:800">${code}</p><p>Vence en ${expiresInMinutes} minutos. Si no fuiste vos, ignorá este correo.</p></div>`,
    });
  },
  async sendPasswordReset({ to, name, code, expiresInMinutes }) {
    await emailService.send({
      to,
      critical: true,
      subject: "Tu código para volver a Fantasy Flag Uruguay",
      text: `Hola ${name}. Tu código es ${code}. Vence en ${expiresInMinutes} minutos.`,
      html: `<div style="font-family:Arial,sans-serif;color:#101713;line-height:1.5"><p>Hola ${escapeHtml(name)},</p><h1 style="font-size:24px">Volvé a tu equipo</h1><p>Usá este código para crear una nueva contraseña:</p><p style="font-size:30px;letter-spacing:8px;font-weight:800">${code}</p><p>Vence en ${expiresInMinutes} minutos.</p></div>`,
    });
  },
});
const fantasyCompetitionService = new FantasyCompetitionService(new PrismaFantasyCompetitionRepository());
const fantasyPlayerService = new FantasyPlayerService(new PrismaFantasyPlayerRepository());
const otpService = new OtpService(userRepository, auxiliaryRepository);
const authService = new AuthService(userRepository, emailService, otpService);
// Las passkeys sólo se guardan en PostgreSQL; con MongoDB quedan deshabilitadas.
const passkeyService = new PasskeyService(userRepository, new PrismaPasskeyRepository(), () =>
  resolvePasskeyConfig(process.env, getDatabaseProvider() === "postgres"),
);
// Igual que las passkeys: las conexiones del MCP sólo existen en PostgreSQL.
const mcpOAuthService = new McpOAuthService(userRepository, new PrismaMcpOAuthRepository(), () =>
  resolveMcpOAuthConfig(process.env, getDatabaseProvider() === "postgres"),
);
const notificationService = new PreApprovedPlayerNotificationService(emailService);
const dashboardService = new DashboardService(reportingRepository);
const playerImportService = new PlayerImportService(
  playerService,
  teamService,
  notificationService,
  auxiliaryRepository,
);
const handyEnvironment = process.env.HANDY_ENVIRONMENT;
const handyEnvironmentConfigured = handyEnvironment === "testing" || handyEnvironment === "production";
const commerceService = new CommerceService(
  new PrismaCommerceRepository(),
  new HandyPaymentProvider({
    merchantSecret: process.env.HANDY_MERCHANT_SECRET || "",
    environment: (handyEnvironmentConfigured ? handyEnvironment : "testing") as HandyEnvironment,
    commerceName: process.env.HANDY_COMMERCE_NAME || "LUFA",
  }),
  {
    liveMode: handyEnvironment === "production",
    returnBaseUrl: (process.env.LUFA_PUBLIC_APP_URL || "http://localhost:3003").replace(/\/$/, ""),
    callbackBaseUrl: (process.env.HANDY_CALLBACK_BASE_URL || "").replace(/\/$/, ""),
    callbackSecret: process.env.HANDY_CALLBACK_SECRET || "",
    reservationMinutes: Number(process.env.COMMERCE_RESERVATION_MINUTES || 30),
    enabled: process.env.COMMERCE_ENABLED === "true",
    environmentConfigured: handyEnvironmentConfigured && Boolean(process.env.HANDY_MERCHANT_SECRET),
  },
);

/** Único composition root del transporte HTTP. */
export const serviceContainer = {
  adminService: new AdminService(playerImportService, auxiliaryRepository, getDatabaseProvider),
  /** Registro de cambios hechos fuera del panel. */
  auditLog: auxiliaryRepository as Pick<typeof auxiliaryRepository, "createAuditLog">,
  analyticsService: new AnalyticsService(reportingRepository),
  analyticsReportService: new AnalyticsReportService(getAnalyticsReportRepository()),
  adminAnalyticsService: new AdminAnalyticsService(tournamentRepository, divisionRepository, reportingRepository),
  authService,
  blobStorageService: new BlobStorageService(fileStorageRepository, getAppEnvironment),
  correctionService: new GameEventCorrectionService(gameService, auxiliaryRepository),
  commerceService,
  dashboardService,
  divisionService,
  emailService,
  fantasyIdentityService,
  fantasyCompetitionService,
  fantasyPlayerService,
  gameService,
  judgeService: new JudgeService(auxiliaryRepository),
  mcpAccessLog: new PrismaMcpAccessLog(),
  mcpOAuthService,
  notificationService,
  passkeyService,
  playerImportService,
  playerService,
  rankingService: new PlayerRankingService(tournamentRepository, divisionRepository, reportingRepository),
  teamDefenseRankingService: new TeamDefenseRankingService(
    gameRepository,
    teamRepository,
    tournamentRepository,
    divisionRepository,
  ),
  standingService,
  statisticsService: new StatisticsService(gameRepository, playerRepository, teamRepository, auxiliaryRepository),
  teamService,
  tournamentBracketService,
  tournamentService: new TournamentService(tournamentRepository, divisionRepository, teamRepository, standingService),
  weeklyDigestEmailService: new WeeklyDigestEmailService(emailService, dashboardService, userRepository),
} as const;

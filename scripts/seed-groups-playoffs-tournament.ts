/**
 * Creates (or updates) a "groups_playoffs" tournament from a spec JSON:
 * teams, groups, guest team, the whole fixture and the playoff placeholders.
 *
 *   npm run db:seed:groups-playoffs -- scripts/data/flag-december-2026.json --dry-run
 *   npm run db:seed:groups-playoffs -- scripts/data/flag-december-2026.json
 *
 * Safe to run again: teams are matched by name, the tournament by name + year +
 * modality and each game by its fixture code. Re-running updates schedule and
 * format data but never touches results or teams already assigned to playoff games.
 * Refuses to write to a non-local database unless `--confirm-prod` is passed.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import path from "node:path";
import { getPrismaClient, disconnectPrisma } from "../packages/database/src/prisma";
import { GameScore } from "../packages/sports/src/entities/valueObjects/Score";
import { TeamStatistics } from "../packages/sports/src/entities/valueObjects/TeamStatistics";
import { parseGroupsPlayoffsSeed, type SeedSpec } from "../packages/sports/src/services/groupsPlayoffsSeed";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const confirmProd = args.includes("--confirm-prod");
const specPath = args.find((arg) => !arg.startsWith("--")) || "scripts/data/flag-december-2026.json";
const modality = (args.find((arg) => arg.startsWith("--modality="))?.split("=")[1] || "flag") as "flag" | "tackle";
const status = args.find((arg) => arg.startsWith("--status="))?.split("=")[1] || "active";

const json = (value: unknown) => JSON.parse(JSON.stringify(value));
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

function assertSafeDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL es requerida");
  const host = new URL(url).hostname;
  const local = ["localhost", "127.0.0.1", "::1"].includes(host);
  console.log(`Base de datos: ${host}${new URL(url).searchParams.get("schema") ? ` (schema ${new URL(url).searchParams.get("schema")})` : ""}`);
  if (!local && !dryRun && !confirmProd) {
    throw new Error(`${host} no es una base local. Revisá el plan con --dry-run y repetí con --confirm-prod para escribir.`);
  }
}

async function main() {
  assertSafeDatabase();
  const spec = JSON.parse(readFileSync(path.resolve(specPath), "utf8")) as SeedSpec;
  const seed = parseGroupsPlayoffsSeed(spec);
  const extra = spec.tournament as { description?: string; rules?: unknown; prizes?: unknown[] };
  const db = getPrismaClient() as any;
  const year = Number(seed.games[0].date.slice(0, 4));
  const startDate = new Date(Math.min(...seed.games.map((game) => game.scheduledDate.getTime())));
  const endDate = new Date(
    Math.max(...seed.games.map((game) => game.scheduledDate.getTime())) + seed.structure.matchDurationMinutes * 60_000,
  );

  console.log(`${dryRun ? "[dry-run] " : ""}${seed.name} · ${modality} · ${seed.teams.length} equipos · ${seed.games.length} partidos`);

  // 1. Division that holds the tournament games (and new teams): the existing one of
  // the spec's category (default "mixto") for this modality. Never create one per tournament.
  const category = (spec.tournament as { division_category?: string }).division_category?.trim() || "mixto";
  const division = await db.division.findFirst({ where: { category, modality }, orderBy: { createdAt: "asc" } });
  if (!division) throw new Error(`No hay una división "${category}" de ${modality}. Creala antes de cargar el torneo.`);
  console.log(`= división "${division.name}" (${division.id})`);

  // 2. Teams: reuse by name (accents and case ignored), create the missing ones.
  const existingTeams = await db.team.findMany({ where: { division: { modality } } });
  const teamIdByCode = new Map<string, string>();
  for (const team of seed.teams) {
    const matches = existingTeams.filter((row: any) => normalize(row.name) === normalize(team.name));
    const match = matches.find((row: any) => row.status === "active") || matches[0];
    if (matches.length > 1) console.warn(`! "${team.name}" coincide con ${matches.length} equipos; se usa ${match.id}`);
    if (match) {
      console.log(`= ${team.code} ${team.name} → equipo existente ${match.id}`);
      teamIdByCode.set(team.code, match.id);
      continue;
    }
    console.log(`+ ${team.code} ${team.name} (equipo nuevo)`);
    if (!dryRun) {
      const created = await db.team.create({
        data: {
          name: team.name,
          colors: { primary: "#12324a", secondary: "#ffffff" },
          divisionId: division.id,
          contact: {},
          registrationDate: new Date(),
          status: "active",
        },
      });
      await db.divisionTeam.create({ data: { divisionId: division.id, teamId: created.id } });
      teamIdByCode.set(team.code, created.id);
    } else {
      teamIdByCode.set(team.code, `nuevo:${team.code}`);
    }
  }

  // 3. Tournament.
  let tournament = await db.tournament.findFirst({ where: { name: seed.name, year, modality } });
  const tournamentData = {
    name: seed.name,
    season: "Diciembre",
    year,
    startDate,
    endDate,
    format: "groups_playoffs",
    playoffCriteria: null,
    modality,
    description: extra.description || `${seed.structure.groups.length} grupos y playoffs por puesto`,
    // The tournament pages expect rules and prizes; the spec can override the create-form defaults.
    rules: json(
      extra.rules || {
        gameDuration: seed.structure.matchDurationMinutes,
        quarters: 4,
        timeoutsPerTeam: 3,
        playersPerTeam: 7,
        minimumPlayers: 5,
        overtimeRules: "A confirmar por la organización",
        scoringRules: { touchdown: 6, extraPoint1Yard: 1, extraPoint5Yard: 2, extraPoint10Yard: 3, safety: 2, fieldGoal: 3 },
      },
    ),
    prizes: json(extra.prizes || []),
  };
  if (tournament) {
    console.log(`= torneo existente ${tournament.id} (se actualiza la estructura, se conserva el sorteo)`);
    const manualGroupOrder = tournament.structure?.manualGroupOrder || {};
    if (!dryRun) {
      tournament = await db.tournament.update({
        where: { id: tournament.id },
        data: { ...tournamentData, structure: json({ ...seed.structure, manualGroupOrder }) },
      });
    }
  } else {
    console.log(`+ torneo (${status})`);
    if (!dryRun) {
      tournament = await db.tournament.create({ data: { ...tournamentData, status, structure: json(seed.structure) } });
    }
  }
  if (dryRun && !tournament) {
    printFixture(seed, teamIdByCode);
    return;
  }

  if (!dryRun) {
    await db.tournamentDivision.upsert({
      where: { tournamentId_divisionId: { tournamentId: tournament.id, divisionId: division.id } },
      create: { tournamentId: tournament.id, divisionId: division.id },
      update: {},
    });
    for (const [ordinal, team] of seed.teams.entries()) {
      const membership = {
        ordinal,
        groupCode: team.groupCode,
        isGuest: team.isGuest,
        fixedFinalPosition: team.fixedFinalPosition,
        code: team.code,
      };
      const teamId = teamIdByCode.get(team.code)!;
      await db.tournamentTeam.upsert({
        where: { tournamentId_teamId: { tournamentId: tournament.id, teamId } },
        create: { tournamentId: tournament.id, teamId, ...membership },
        update: membership,
      });
      await db.divisionTeam.upsert({
        where: { divisionId_teamId: { divisionId: division.id, teamId } },
        create: { divisionId: division.id, teamId },
        update: {},
      });
    }
  }

  // 4. Games, matched by fixture code.
  const existingGames = dryRun
    ? []
    : await db.game.findMany({ where: { tournamentId: tournament.id, formatCode: { not: null } } });
  // The domain requires a venue address; the spec may give one in tournament.venue_address.
  const venueAddress = (spec.tournament as { venue_address?: string }).venue_address?.trim() || "A confirmar";
  const zeroScore = json(GameScore.zero());
  const emptyStats = json({ home: TeamStatistics.empty(), away: TeamStatistics.empty() });
  let created = 0;
  let updated = 0;
  for (const game of seed.games) {
    const formatData = {
      formatCode: game.code,
      stage: game.stage,
      groupCode: game.groupCode,
      countsForStandings: game.countsForStandings,
      fieldNumber: game.fieldNumber,
      homeSource: game.homeSource ? json(game.homeSource) : undefined,
      awaySource: game.awaySource ? json(game.awaySource) : undefined,
      label: game.label,
      decidesPlaces: game.decidesPlaces ? json(game.decidesPlaces) : undefined,
      exclusiveSlot: game.exclusiveSlot,
      scheduledDate: game.scheduledDate,
      venue: { name: game.fieldName, address: venueAddress },
      phase: game.phase,
    };
    const fixedTeams = {
      homeTeamId: game.homeCode ? teamIdByCode.get(game.homeCode) : null,
      awayTeamId: game.awayCode ? teamIdByCode.get(game.awayCode) : null,
    };
    const existing = existingGames.find((row: any) => row.formatCode === game.code);
    if (existing) {
      updated += 1;
      if (!dryRun) {
        await db.game.update({
          where: { id: existing.id },
          // Group games keep the spec teams; playoff teams belong to the resolver.
          data: { ...formatData, ...(game.homeCode || game.awayCode ? fixedTeams : {}) },
        });
      }
    } else {
      created += 1;
      if (!dryRun) {
        await db.game.create({
          data: {
            ...formatData,
            ...fixedTeams,
            tournamentId: tournament.id,
            divisionId: division.id,
            status: "scheduled",
            officials: [],
            score: zeroScore,
            statistics: emptyStats,
          },
        });
      }
    }
  }
  console.log(`${dryRun ? "[dry-run] " : ""}partidos: ${created} nuevos, ${updated} actualizados`);
  printFixture(seed, teamIdByCode);
  if (!dryRun) console.log(`Listo: /tournaments/${tournament.id}`);
}

function printFixture(seed: ReturnType<typeof parseGroupsPlayoffsSeed>, teamIdByCode: Map<string, string>) {
  const nameByCode = new Map(seed.teams.map((team) => [team.code, team.name]));
  for (const game of seed.games) {
    const side = (code: string | null, source: unknown) =>
      code ? `${nameByCode.get(code)}${teamIdByCode.get(code)?.startsWith("nuevo:") ? "*" : ""}` : JSON.stringify(source);
    console.log(
      `  ${game.code.padEnd(5)} ${game.date} ${game.time} C${game.fieldNumber} ${game.stage.padEnd(16)} ${side(game.homeCode, game.homeSource)} vs ${side(game.awayCode, game.awaySource)}`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());

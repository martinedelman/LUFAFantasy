"use client";

import {
  STATUS_LABELS,
  compactPlaceholder,
  groupStyle,
  isPlayoff,
  sourceGroup,
  stageCardClass,
  stageTitle,
  winnerOf,
  type BracketGame,
  type BracketView,
  type FormatTeam,
  type TeamSource,
} from "./model";

interface GameCardProps {
  game: BracketGame;
  view: BracketView;
  teamsById: Map<string, FormatTeam>;
  dimmed?: boolean;
  large?: boolean;
  isAdmin?: boolean;
  onEditResult?: (game: BracketGame) => void;
  onEditAssignment?: (game: BracketGame) => void;
}

function TeamChip({
  teamId,
  placeholder,
  source,
  view,
  title,
  teamsById,
  isWinner,
  dark,
}: {
  teamId: string | null;
  placeholder: string;
  source: TeamSource | null;
  view: BracketView;
  title: string;
  teamsById: Map<string, FormatTeam>;
  isWinner: boolean;
  dark: boolean;
}) {
  const team = teamId ? teamsById.get(teamId) : undefined;
  if (!team) {
    const group = sourceGroup(source);
    const chip = group ? groupStyle(view.structure.groups, group).card : dark ? "bg-black/15" : "bg-white/15";
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-0.5 font-bold ${group ? `${chip} text-xs text-white` : "text-[15px]"}`}
        title={title}
      >
        {placeholder}
      </span>
    );
  }
  const style = team.isGuest ? groupStyle([], null) : groupStyle(view.structure.groups, team.groupCode);
  return (
    <span
      className={`inline-flex min-w-0 items-center truncate rounded px-1.5 py-0.5 text-[13px] font-bold text-white ${style.chip} ${
        isWinner ? "ring-2 ring-white/80" : ""
      }`}
      title={team.name}
    >
      {team.shortName && team.name.length > 14 ? team.shortName : team.name}
    </span>
  );
}

export default function GameCard({
  game,
  view,
  teamsById,
  dimmed,
  large,
  isAdmin,
  onEditResult,
  onEditAssignment,
}: GameCardProps) {
  const winner = winnerOf(game);
  const dark = ["semifinal_gold", "place_3", "final"].includes(game.stage);
  const showScore = game.status === "completed" || game.status === "in_progress";
  const title = stageTitle(game, view, teamsById);
  const placeTitle =
    game.stage === "place_3" || game.stage === "place_5" || game.stage === "place_7" || game.stage === "final"
      ? game.label || game.code
      : null;
  const bothKnown = Boolean(game.homeTeamId && game.awayTeamId);

  return (
    <article
      className={`relative flex h-full min-h-[64px] min-w-0 flex-col justify-center overflow-hidden rounded-lg px-2.5 py-2 shadow-sm transition-opacity sm:px-3 ${stageCardClass(
        game,
        view.structure.groups,
      )} ${dimmed ? "opacity-25" : ""}`}
      aria-label={`${game.label || game.code}`}
    >
      <div className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ${large ? "justify-center text-center" : ""}`}>
        <p className={`text-[10px] font-bold uppercase tracking-[0.12em] ${dark ? "text-black/70" : "text-white/80"}`}>
          {game.stage === "quarterfinal" ? game.label || game.code : title}
          {game.stage === "semifinal_gold" || game.stage === "semifinal_silver" ? ` ${game.code.slice(-1)}` : ""}
          {placeTitle && (bothKnown || game.status !== "scheduled") ? ` · ${placeTitle}` : ""}
        </p>
        {game.status !== "scheduled" && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
              game.status === "in_progress"
                ? "animate-pulse bg-red-600 text-white"
                : dark
                  ? "bg-black/15"
                  : "bg-black/25 text-white"
            }`}
          >
            {STATUS_LABELS[game.status]}
          </span>
        )}
        {game.assignmentLocked && <span className="text-[10px] font-semibold opacity-80">Cruce manual</span>}
      </div>

      {placeTitle && !bothKnown && game.status === "scheduled" ? (
        <p className={`mt-0.5 font-extrabold ${large ? "text-center text-2xl tracking-[0.12em] uppercase" : "text-base"}`}>
          {placeTitle}
        </p>
      ) : null}

      <div
        className={`mt-1 flex flex-wrap items-center gap-1.5 ${large ? "justify-center" : ""} ${
          placeTitle && !bothKnown && game.status === "scheduled" ? "text-xs opacity-80" : ""
        }`}
      >
        <TeamChip
          teamId={game.homeTeamId}
          placeholder={compactPlaceholder(game.homeSource, view.games, game.homePlaceholder)}
          title={game.homePlaceholder}
          source={game.homeSource}
          view={view}
          teamsById={teamsById}
          isWinner={Boolean(winner && winner === game.homeTeamId)}
          dark={dark}
        />
        {showScore ? (
          <span className="font-mono text-sm font-extrabold tabular-nums">
            {game.homeScore} – {game.awayScore}
          </span>
        ) : (
          <span className={`text-[11px] ${dark ? "text-black/60" : "text-white/70"}`}>vs</span>
        )}
        <TeamChip
          teamId={game.awayTeamId}
          placeholder={compactPlaceholder(game.awaySource, view.games, game.awayPlaceholder)}
          title={game.awayPlaceholder}
          source={game.awaySource}
          view={view}
          teamsById={teamsById}
          isWinner={Boolean(winner && winner === game.awayTeamId)}
          dark={dark}
        />
      </div>

      {isAdmin && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onEditResult?.(game)}
            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${dark ? "bg-black/15 hover:bg-black/25" : "bg-white/20 hover:bg-white/30"}`}
          >
            Resultado
          </button>
          {isPlayoff(game.stage) && (
            <button
              type="button"
              onClick={() => onEditAssignment?.(game)}
              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${dark ? "bg-black/15 hover:bg-black/25" : "bg-white/20 hover:bg-white/30"}`}
            >
              Cruce
            </button>
          )}
        </div>
      )}
    </article>
  );
}

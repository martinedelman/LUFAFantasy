"use client";

import {
  STATUS_LABELS,
  compactPlaceholder,
  groupStyle,
  isPlayoff,
  sourceGroup,
  stageCardStyle,
  stageTitle,
  winnerOf,
  type BracketGame,
  type BracketView,
  type FormatTeam,
  type GameStatus,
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

/** Same status tones as the rest of the site (green = finished, red = live, amber = suspended). */
const STATUS_TONES: Record<GameStatus, string> = {
  scheduled: "bg-gray-100 text-gray-700",
  in_progress: "animate-pulse bg-red-100 text-red-800",
  completed: "bg-green-100 text-green-800",
  postponed: "bg-amber-100 text-amber-800",
  cancelled: "bg-gray-200 text-gray-700",
};

function TeamChip({
  teamId,
  placeholder,
  title,
  source,
  view,
  teamsById,
  isWinner,
}: {
  teamId: string | null;
  placeholder: string;
  title: string;
  source: TeamSource | null;
  view: BracketView;
  teamsById: Map<string, FormatTeam>;
  isWinner: boolean;
}) {
  const team = teamId ? teamsById.get(teamId) : undefined;
  if (!team) {
    const group = sourceGroup(source);
    return (
      <span
        className={`inline-flex items-center rounded px-1.5 py-0.5 font-bold ${
          group ? `${groupStyle(view.structure.groups, group).chip} text-xs text-white` : "text-sm text-gray-800"
        }`}
        title={title}
      >
        {placeholder}
      </span>
    );
  }
  const style = team.isGuest ? groupStyle([], null) : groupStyle(view.structure.groups, team.groupCode);
  return (
    <span
      className={`inline-flex min-w-0 items-center truncate rounded px-1.5 py-0.5 text-[13px] font-semibold text-white ${style.chip} ${
        isWinner ? "ring-2 ring-offset-1 ring-green-500" : ""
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
  const style = stageCardStyle(game, view.structure.groups);
  const showScore = game.status === "completed" || game.status === "in_progress";
  const title = stageTitle(game, view, teamsById);
  const placeTitle =
    game.stage === "place_3" || game.stage === "place_5" || game.stage === "place_7" || game.stage === "final"
      ? game.label || game.code
      : null;
  const bothKnown = Boolean(game.homeTeamId && game.awayTeamId);
  const showPlaceHeadline = placeTitle && !bothKnown && game.status === "scheduled";

  return (
    <article
      className={`relative flex h-full min-h-[64px] min-w-0 flex-col justify-center overflow-hidden rounded-md border border-l-4 border-t-[color:var(--border)] border-r-[color:var(--border)] border-b-[color:var(--border)] px-2.5 py-2 text-gray-900 shadow-sm transition-opacity sm:px-3 ${style.card} ${
        dimmed ? "opacity-30" : ""
      }`}
      aria-label={`${game.label || game.code}`}
    >
      <div className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ${large ? "justify-center text-center" : ""}`}>
        <p className={`text-[10px] font-bold uppercase tracking-[0.12em] ${style.label}`}>
          {game.stage === "quarterfinal" ? game.label || game.code : title}
          {game.stage === "semifinal_gold" || game.stage === "semifinal_silver" ? ` ${game.code.slice(-1)}` : ""}
          {placeTitle && !showPlaceHeadline ? ` · ${placeTitle}` : ""}
        </p>
        {game.status !== "scheduled" && (
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${STATUS_TONES[game.status]}`}>
            {STATUS_LABELS[game.status]}
          </span>
        )}
        {game.assignmentLocked && <span className="text-[10px] font-semibold text-gray-500">Cruce manual</span>}
      </div>

      {showPlaceHeadline ? (
        <p className={`mt-0.5 font-bold ${large ? "text-center text-xl uppercase tracking-[0.1em]" : "text-base"}`}>
          {placeTitle}
        </p>
      ) : null}

      <div
        className={`mt-1 flex flex-wrap items-center gap-1.5 ${large ? "justify-center" : ""} ${
          showPlaceHeadline ? "text-xs opacity-80" : ""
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
        />
        {showScore ? (
          <span className="font-mono text-sm font-bold tabular-nums text-gray-900">
            {game.homeScore} – {game.awayScore}
          </span>
        ) : (
          <span className="text-[11px] text-gray-500">vs</span>
        )}
        <TeamChip
          teamId={game.awayTeamId}
          placeholder={compactPlaceholder(game.awaySource, view.games, game.awayPlaceholder)}
          title={game.awayPlaceholder}
          source={game.awaySource}
          view={view}
          teamsById={teamsById}
          isWinner={Boolean(winner && winner === game.awayTeamId)}
        />
      </div>

      {isAdmin && (
        <div className={`mt-1.5 flex flex-wrap gap-1.5 ${large ? "justify-center" : ""}`}>
          <button
            type="button"
            onClick={() => onEditResult?.(game)}
            className="rounded border border-gray-300 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
          >
            Resultado
          </button>
          {isPlayoff(game.stage) && (
            <button
              type="button"
              onClick={() => onEditAssignment?.(game)}
              className="rounded border border-gray-300 bg-white px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
            >
              Cruce
            </button>
          )}
        </div>
      )}
    </article>
  );
}

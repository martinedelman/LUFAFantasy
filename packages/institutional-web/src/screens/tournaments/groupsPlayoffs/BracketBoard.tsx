"use client";

import GameCard from "./GameCard";
import { gameHasTeam, type BracketGame, type BracketView, type FormatStage, type FormatTeam } from "./model";

interface BracketBoardProps {
  view: BracketView;
  teamsById: Map<string, FormatTeam>;
  teamFilter: string;
  isAdmin: boolean;
  onEditResult: (game: BracketGame) => void;
  onEditAssignment: (game: BracketGame) => void;
}

const COLUMNS: { title: string; subtitle: string; stages: FormatStage[] }[] = [
  { title: "Cuartos", subtitle: "Cruces entre grupos", stages: ["quarterfinal"] },
  { title: "Semis Oro", subtitle: "Por 1°–4°", stages: ["semifinal_gold"] },
  { title: "Semis Plata", subtitle: "Por 5°–8°", stages: ["semifinal_silver"] },
  { title: "Por puesto", subtitle: "Final, 3°, 5° y 7°", stages: ["final", "place_3", "place_5", "place_7"] },
];

export default function BracketBoard(props: BracketBoardProps) {
  const { view, teamFilter } = props;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((column) => {
        const games = column.stages.flatMap((stage) =>
          view.games
            .filter((game) => game.stage === stage)
            .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || (a.fieldNumber || 0) - (b.fieldNumber || 0)),
        );
        if (!games.length) return null;
        return (
          <section key={column.title} className="rounded-2xl bg-[#1b2740] p-4 text-white shadow-lg">
            <h3 className="text-lg font-extrabold">{column.title}</h3>
            <p className="mb-3 text-xs text-slate-400">{column.subtitle}</p>
            <div className="space-y-3">
              {games.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  view={view}
                  teamsById={props.teamsById}
                  dimmed={Boolean(teamFilter) && !gameHasTeam(game, teamFilter)}
                  isAdmin={props.isAdmin}
                  onEditResult={props.onEditResult}
                  onEditAssignment={props.onEditAssignment}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

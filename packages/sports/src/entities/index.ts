// Base classes
export { Entity } from "./base/Entity";
export { ValueObject } from "./base/ValueObject";
export { AggregateRoot } from "./base/AggregateRoot";

export { ContactInfo } from "./valueObjects/ContactInfo";

export { DEFAULT_MODALITY, MODALITIES, isModality } from "./Modality";
export type { Modality } from "./Modality";

// Entities
export { User } from "./User";
export type { UserRole } from "./User";

export { Tournament } from "./Tournament";
export type { PlayoffCriteria, TournamentStatus, TournamentFormat } from "./Tournament";

export { Team } from "./Team";
export type { TeamStatus } from "./Team";

export { Player } from "./Player";
export type { PlayerPosition, PlayerStatus } from "./Player";

export { Game } from "./Game";
export type { GamePhase, GameStatus, GameStatistics } from "./Game";

export { Standing } from "./Standing";

export { Division } from "./Division";
export type { DivisionCategory } from "./Division";

export {
  GROUPS_PLAYOFFS_FORMAT,
  PLAYOFF_STAGES,
  DEFAULT_GROUP_TIEBREAKERS,
  isPlayoffStage,
  normalizeTournamentStructure,
  describeTeamSource,
} from "./GroupsPlayoffsFormat";
export type {
  FormatStage,
  TeamSource,
  GameFormatInfo,
  ScheduleBreak,
  FormatGroup,
  GroupTiebreaker,
  TournamentStructure,
  FormatTeam,
} from "./GroupsPlayoffsFormat";

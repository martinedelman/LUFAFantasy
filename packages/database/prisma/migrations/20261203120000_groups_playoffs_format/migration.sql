-- Groups + guest + placeholder playoffs tournament format.
ALTER TABLE "tournaments" ADD COLUMN "structure" JSONB;

ALTER TABLE "tournament_teams"
  ADD COLUMN "group_code" TEXT,
  ADD COLUMN "is_guest" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "fixed_final_position" INTEGER,
  ADD COLUMN "code" TEXT;

ALTER TABLE "games"
  ADD COLUMN "format_code" TEXT,
  ADD COLUMN "stage" TEXT,
  ADD COLUMN "group_code" TEXT,
  ADD COLUMN "counts_for_standings" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "field_number" INTEGER,
  ADD COLUMN "home_source" JSONB,
  ADD COLUMN "away_source" JSONB,
  ADD COLUMN "label" TEXT,
  ADD COLUMN "decides_places" JSONB,
  ADD COLUMN "exclusive_slot" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "assignment_locked" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "games_tournament_id_format_code_idx" ON "games"("tournament_id", "format_code");

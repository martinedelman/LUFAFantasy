import type { NextRequest } from "next/server";
import type { PlayerResponseDto } from "@lufa/contracts";
import type { Player } from "@lufa/sports/entities/Player";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { toPlayerResponseDto, toPublicPlayerResponseDto } from "@/mappers";

export type PlayerViewer = { email: string; role: string } | null;

/** The response depends on who asks, so no shared cache may store it. */
export const PLAYER_RESPONSE_HEADERS = { "Cache-Control": "private, no-store" };

export function normalizeEmail(email?: string | null) {
  return email?.trim().toLowerCase() || "";
}

/** Resolves the session, if any. A missing or invalid session is an anonymous visitor. */
export async function getPlayerViewer(request: NextRequest): Promise<PlayerViewer> {
  const token = getSessionTokenFromRequest(request);
  if (!token) return null;
  try {
    return await serviceContainer.authService.verifyToken(token);
  } catch {
    return null;
  }
}

export function canViewPrivateData(viewer: PlayerViewer, playerEmail?: string | null) {
  if (!viewer) return false;
  if (viewer.role === "admin") return true;
  const email = normalizeEmail(playerEmail);
  return email !== "" && normalizeEmail(viewer.email) === email;
}

export function toPlayerDtoFor(viewer: PlayerViewer, player: Player): PlayerResponseDto {
  return canViewPrivateData(viewer, player.email) ? toPlayerResponseDto(player) : toPublicPlayerResponseDto(player);
}

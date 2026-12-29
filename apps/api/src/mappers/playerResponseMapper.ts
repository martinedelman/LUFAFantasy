import type { Player } from "@lufa/sports/entities/Player";
import type { PlayerResponseDto, PlayerSummaryResponseDto } from "@lufa/contracts";

// Placeholder stored when an imported player has no birthdate.
const UNKNOWN_BIRTHDATE = "1900-01-01";

function publicAge(dateOfBirth: Date, today = new Date()): number | null {
  if (Number.isNaN(dateOfBirth.getTime()) || dateOfBirth.toISOString().startsWith(UNKNOWN_BIRTHDATE)) return null;
  const monthDiff = today.getUTCMonth() - dateOfBirth.getUTCMonth();
  const hadBirthday = monthDiff > 0 || (monthDiff === 0 && today.getUTCDate() >= dateOfBirth.getUTCDate());
  return today.getUTCFullYear() - dateOfBirth.getUTCFullYear() - (hadBirthday ? 0 : 1);
}

/** Safe for anonymous visitors: fields are listed one by one so new ones stay private by default. */
export function toPublicPlayerResponseDto(player: Player): PlayerResponseDto {
  return {
    _id: player.id,
    firstName: player.firstName,
    lastName: player.lastName,
    profilePicture: player.profilePicture,
    age: publicAge(player.dateOfBirth),
    team: player.team,
    jerseyNumber: player.jerseyNumber,
    position: player.position,
    secondaryPosition: player.secondaryPosition,
    height: player.height,
    experience: player.experience,
    registrationDate: player.registrationDate.toISOString(),
    status: player.status,
    createdAt: player.createdAt?.toISOString(),
    updatedAt: player.updatedAt?.toISOString(),
  };
}

/** Includes personal data: only for admins and the player. */
export function toPlayerResponseDto(player: Player): PlayerResponseDto {
  return {
    ...toPublicPlayerResponseDto(player),
    email: player.email,
    phone: player.phone,
    dateOfBirth: player.dateOfBirth.toISOString(),
    weight: player.weight,
    emergencyContact: player.emergencyContact,
  };
}

export function toPlayerSummaryResponseDto(player: Player): PlayerSummaryResponseDto {
  return {
    _id: player.id ?? "",
    firstName: player.firstName,
    lastName: player.lastName,
    jerseyNumber: player.jerseyNumber,
    position: player.position,
    secondaryPosition: player.secondaryPosition,
    status: player.status,
  };
}

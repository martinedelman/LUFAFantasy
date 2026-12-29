import type { EmergencyContact, Modality, PlayerPosition, PlayerStatus } from "../types";

export interface PlayerModalityProfileDto {
  modality: Modality;
  jerseyNumber: number | null;
  position: PlayerPosition;
  secondaryPosition?: PlayerPosition | null;
}

export interface PlayerResponseDto {
  _id?: string;
  firstName: string;
  lastName: string;
  profilePicture?: string;
  /** Private: only for admins and the player. */
  email?: string;
  /** Private: only for admins and the player. */
  phone?: string;
  /** Private: only for admins and the player. Public reads get `age`. */
  dateOfBirth?: string;
  /** Null when the birthdate is unknown. */
  age: number | null;
  team: string;
  jerseyNumber?: number | null;
  position: PlayerPosition;
  secondaryPosition?: PlayerPosition;
  height?: number;
  /** Private: only for admins and the player. */
  weight?: number;
  experience?: string;
  /** Private: only for admins and the player. */
  emergencyContact?: EmergencyContact;
  registrationDate: string;
  status: PlayerStatus;
  createdAt?: string;
  updatedAt?: string;
  /** Number and positions per modality; only on single-player reads. */
  profiles?: PlayerModalityProfileDto[];
  /** Modality of the primary team; only on single-player reads. */
  homeModality?: Modality;
}

import { User } from "@lufa/sports/entities/User";
import type { UserRole } from "@lufa/sports/entities/User";
import type { IUserRepository } from "../ports";
import { verifySessionToken, createSessionToken } from "../sessionToken";
import { OtpService } from "./OtpService";

export interface AuthEmailPort {
  sendTemplate(template:
    | {
        name: "registration-verification";
        to: string;
        data: { name: string; verificationUrl: string; code: string; expiresInMinutes: number };
      }
    | {
        name: "password-reset";
        to: string;
        data: { name: string; code: string; expiresInMinutes: number };
      }): Promise<unknown>;
}

/**
 * Servicio de autenticación
 * Maneja login, registro y verificación de usuarios
 */
export class AuthService {
  constructor(
    private readonly userRepo: IUserRepository,
    private readonly emailService: AuthEmailPort,
    private readonly otpService: OtpService,
  ) {}

  /**
   * Realiza login de un usuario
   */
  async login(email: string, password: string): Promise<{ user: User; token: string }> {
    const user = await this.userRepo.findByEmail(email);

    if (!user) {
      throw new Error("Credenciales inválidas");
    }

    if (!user.isActive) {
      throw new Error("Usuario pendiente de verificación");
    }

    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      throw new Error("Credenciales inválidas");
    }

    const token = createSessionToken({
      userId: user.id!,
      name: user.name,
      email: user.email,
      role: user.role,
    });

    return { user, token };
  }

  /**
   * Registra un nuevo usuario. La cuenta queda activa al instante (sin
   * verificación por email) y se devuelve la sesión ya iniciada.
   */
  async register(data: {
    email: string;
    password: string;
    name: string;
    role?: UserRole;
  }): Promise<{ user: User; token: string }> {
    // Verificar que el email no esté en uso
    const existingUser = await this.userRepo.findByEmail(data.email);
    if (existingUser) {
      throw new Error("El email ya está registrado");
    }

    // Hashear contraseña
    const passwordHash = await User.hashPassword(data.password);

    // Crear usuario activo
    const user = new User(data.email, passwordHash, data.name, data.role || "user", true);

    // Validar
    const validation = user.validate();
    if (!validation.isValid) {
      throw new Error(validation.errors.join(", "));
    }

    const createdUser = await this.userRepo.create(user);
    const token = createSessionToken({
      userId: createdUser.id!,
      name: createdUser.name,
      email: createdUser.email,
      role: createdUser.role,
    });

    return { user: createdUser, token };
  }

  async verifyRegistration(data: { token: string; code: string }): Promise<{ user: User; token: string }> {
    const { user, sessionToken } = await this.otpService.verifyRegistrationOtp(data);
    return { user, token: sessionToken };
  }

  async requestPasswordReset(email: string): Promise<void> {
    const normalizedEmail = email.trim().toLowerCase();
    const user = await this.userRepo.findByEmail(normalizedEmail);

    if (!user || !user.isActive) {
      return;
    }

    const otp = await this.otpService.createPasswordResetOtp(user);
    await this.emailService.sendTemplate({
      name: "password-reset",
      to: user.email,
      data: {
        name: user.name,
        code: otp.code,
        expiresInMinutes: otp.expiresInMinutes,
      },
    });
  }

  async resetPassword(data: { email: string; code: string; password: string }): Promise<void> {
    if (data.password.length < 6) {
      throw new Error("La contraseña debe tener al menos 6 caracteres");
    }

    const user = await this.otpService.verifyPasswordResetOtp({
      email: data.email,
      code: data.code,
    });
    const passwordHash = await User.hashPassword(data.password);
    await this.userRepo.updatePasswordHash(user.id!, passwordHash);
  }

  /**
   * Verifica un token y retorna el usuario
   */
  async verifyToken(token: string): Promise<User> {
    const payload = verifySessionToken(token);

    if (!payload) {
      throw new Error("Token inválido o expirado");
    }

    const user = await this.userRepo.findById(payload.userId);

    if (!user) {
      throw new Error("Usuario no encontrado");
    }

    if (!user.isActive) {
      throw new Error("Usuario inactivo");
    }

    return user;
  }

  /**
   * Verifica si un usuario es administrador activo desde el token
   */
  async verifyAdmin(token: string): Promise<boolean> {
    try {
      const user = await this.verifyToken(token);
      return user.isAdmin() && user.isActive;
    } catch (error) {
      // Un token vencido es normal; una base caída también cae acá y sin esto se vería como 403.
      console.warn("[AUTH] verifyAdmin rechazado:", error instanceof Error ? error.message : error);
      return false;
    }
  }

  async verifyLiveMatchAccess(token: string): Promise<boolean> {
    try {
      const user = await this.verifyToken(token);
      return user.canUseLiveMatch();
    } catch (error) {
      // Un token vencido es normal; una base caída también cae acá y sin esto se vería como 403.
      console.warn("[AUTH] verifyLiveMatchAccess rechazado:", error instanceof Error ? error.message : error);
      return false;
    }
  }

  /**
   * Obtiene un usuario por ID
   */
  async getUserById(id: string): Promise<User | null> {
    return await this.userRepo.findById(id);
  }
}

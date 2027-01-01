"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";
import { useAuth } from "../hooks/useAuth";
import { useSiteConfig } from "../site/SiteConfig";

const navigation = [
  { name: "Torneos", href: "/tournaments" },
  { name: "Equipos", href: "/teams" },
  { name: "Jugadores", href: "/players" },
  { name: "Partidos", href: "/games" },
  { name: "Posiciones", href: "/standings" },
  { name: "Rankings", href: "/rankings" },
];

export default function Navbar() {
  const site = useSiteConfig();
  const pathname = usePathname();
  const isPrintTemplateRoute = pathname?.includes("/print-template");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [pendingCorrectionCount, setPendingCorrectionCount] = useState(0);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const { user, signOut } = useAuth();
  const canViewPlayerRegistrations = user?.role === "entrenador_juveniles" || user?.role === "admin";
  const canViewAnalytics = user?.role === "admin" || user?.role === "entrenador_juveniles" || user?.role === "redes";

  const trackNavigation = (label: string, href: string, location: "desktop" | "mobile") => {
    if (user?.role === "admin") return;

    track("Navigation clicked", {
      label,
      href,
      location,
      isAuthenticated: Boolean(user),
      userRole: user?.role || "guest",
    });
  };

  const handleSignOut = () => {
    if (user?.role !== "admin") {
      track("Logout clicked", {
        location: isMenuOpen ? "mobile" : "desktop",
        userRole: user?.role || "unknown",
      });
    }
    signOut();
    setIsUserMenuOpen(false);
  };

  const linkBaseClass =
    "px-3 py-2 rounded-full text-sm font-medium transition-colors duration-200 border border-transparent";

  const refreshPendingCorrections = useCallback(
    async (signal?: AbortSignal) => {
      if (user?.role !== "admin") {
        setPendingCorrectionCount(0);
        return;
      }

      try {
        const response = await fetch("/api/admin/game-event-corrections", {
          cache: "no-store",
          signal,
        });
        const payload = (await response.json()) as { success?: boolean; data?: unknown[] };

        if (response.ok && payload.success && Array.isArray(payload.data)) {
          setPendingCorrectionCount(payload.data.length);
        }
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setPendingCorrectionCount(0);
        }
      }
    },
    [user?.role],
  );

  useEffect(() => {
    if (!isMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;

      if (mobileMenuRef.current?.contains(target) || mobileMenuButtonRef.current?.contains(target)) {
        return;
      }

      setIsMenuOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isMenuOpen]);

  useEffect(() => {
    if (!isUserMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;

      if (userMenuRef.current?.contains(target) || userMenuButtonRef.current?.contains(target)) {
        return;
      }

      setIsUserMenuOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isUserMenuOpen]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la carga marca su estado (cargando/error/vacío) antes de pedir los datos
    refreshPendingCorrections(controller.signal);

    return () => {
      controller.abort();
    };
  }, [refreshPendingCorrections]);

  useEffect(() => {
    const handleCorrectionsUpdated = () => {
      refreshPendingCorrections();
    };

    window.addEventListener("lufa:live-corrections-updated", handleCorrectionsUpdated);
    return () => {
      window.removeEventListener("lufa:live-corrections-updated", handleCorrectionsUpdated);
    };
  }, [refreshPendingCorrections]);

  const pendingCorrectionBadgeLabel =
    pendingCorrectionCount === 1
      ? "1 corrección Live pendiente"
      : `${pendingCorrectionCount} correcciones Live pendientes`;
  const pendingCorrectionBadge =
    pendingCorrectionCount > 0 ? (
      <span
        className="absolute -right-1 -top-1 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full border-2 border-blue-900 bg-amber-500 px-1 text-[11px] font-bold leading-none text-white shadow-sm"
        aria-label={pendingCorrectionBadgeLabel}
        title={pendingCorrectionBadgeLabel}
      >
        {pendingCorrectionCount}
      </span>
    ) : null;
  const pendingCorrectionInlineBadge =
    pendingCorrectionCount > 0 ? (
      <span
        className="ml-2 inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-xs font-bold text-white"
        aria-label={pendingCorrectionBadgeLabel}
        title={pendingCorrectionBadgeLabel}
      >
        {pendingCorrectionCount}
      </span>
    ) : null;

  if (isPrintTemplateRoute) {
    return null;
  }

  return (
    <nav className="sticky top-0 z-50 border-b border-white/10 bg-blue-900/70 text-white backdrop-blur-xl shadow-2xl h-[70px]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-[70px]">
          {/* Logo */}
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="flex items-center group">
              <div className="h-8 w-8 md:h-9 md:w-9 rounded-md overflow-hidden bg-white/95 border border-white/30 shadow-md flex-shrink-0 ring-1 ring-white/10 transition-transform hover:scale-110">
                <Image
                  src={site.logo.src}
                  alt={site.logo.alt}
                  width={36}
                  height={36}
                  className="h-full w-full object-cover"
                  priority
                />
              </div>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <div className="hidden min-[950px]:flex items-center space-x-6">
            <div className="flex space-x-6">
              {navigation.map((item) => (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={() => trackNavigation(item.name, item.href, "desktop")}
                  className={`${linkBaseClass} ${
                    pathname === item.href
                      ? "bg-white/16 text-white border-white/20 shadow-sm"
                      : "text-green-50/90 hover:bg-white/10 hover:text-white hover:border-white/10"
                  }`}
                >
                  <span>{item.name}</span>
                </Link>
              ))}
            </div>

            {/* User Menu */}
            {user ? (
              <div className="relative">
                <button
                  ref={userMenuButtonRef}
                  onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                  className="flex items-center space-x-2 px-3 py-2 rounded-full text-sm font-medium text-green-50/90 border border-transparent hover:bg-white/10 hover:text-white hover:border-white/10 transition-colors duration-200"
                >
                  <div className="relative w-8 h-8 bg-white/14 rounded-full flex items-center justify-center border border-white/15">
                    {user.name?.charAt(0).toUpperCase()}
                    {pendingCorrectionBadge}
                  </div>
                  <span>{user.name}</span>
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {isUserMenuOpen && (
                  <div
                    ref={userMenuRef}
                    className="absolute right-0 mt-2 w-56 rounded-2xl border border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_18px_40px_rgba(15,23,42,0.18)] py-2 z-50 overflow-hidden"
                  >
                    <div className="px-4 py-3 text-sm text-gray-700 border-b border-slate-200">
                      <div className="font-medium">{user.name}</div>
                      <div className="text-gray-500">{user.email}</div>
                      {user.role === "admin" && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800 mt-1">
                          Administrador
                        </span>
                      )}
                      {user.role === "entrenador_juveniles" && (
                        <span className="mt-1 inline-flex items-center rounded bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">
                          Entrenador juveniles
                        </span>
                      )}
                      {user.role === "redes" && (
                        <span className="mt-1 inline-flex items-center rounded bg-fuchsia-100 px-2 py-0.5 text-xs font-medium text-fuchsia-800">
                          Redes
                        </span>
                      )}
                    </div>{" "}
                    <Link
                      href="/profile"
                      onClick={() => trackNavigation("Mi Perfil", "/profile", "desktop")}
                      className="block px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                    >
                      Mi Perfil
                    </Link>
                    {canViewPlayerRegistrations && (
                      <Link
                        href="/jugadores-inscriptos"
                        onClick={() => trackNavigation("Jugadores Inscriptos", "/jugadores-inscriptos", "desktop")}
                        className="block px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                      >
                        Jugadores Inscriptos
                      </Link>
                    )}
                    {canViewAnalytics && (
                      <Link href="/analytics" onClick={() => trackNavigation("Estadísticas explorables", "/analytics", "desktop")} className="block px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-slate-100">
                        Estadísticas explorables
                      </Link>
                    )}
                    {user.role === "admin" && (
                      <>
                        <div className="border-t border-slate-200 my-1"></div>
                        <div className="px-4 py-2 text-xs font-medium text-gray-500 uppercase tracking-wider">
                          Administración
                        </div>
                        <Link
                          href="/teams/create"
                          onClick={() => trackNavigation("Crear Equipo", "/teams/create", "desktop")}
                          className="block px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                        >
                          Crear Equipo
                        </Link>
                        <Link
                          href="/players/create"
                          onClick={() => trackNavigation("Crear Jugador", "/players/create", "desktop")}
                          className="block px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                        >
                          Crear Jugador
                        </Link>
                        <Link
                          href="/tournaments/new"
                          onClick={() => trackNavigation("Crear Torneo", "/tournaments/new", "desktop")}
                          className="block px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                        >
                          Crear Torneo
                        </Link>
                        <Link
                          href="/admin#live-corrections"
                          onClick={() => trackNavigation("Panel Admin", "/admin", "desktop")}
                          className="block px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                        >
                          Panel Admin
                        </Link>
                      </>
                    )}
                    <button
                      onClick={handleSignOut}
                      className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-slate-100"
                    >
                      Cerrar Sesión
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center space-x-4">
                <Link
                  href="/auth/signin"
                  onClick={() => trackNavigation("Iniciar Sesión", "/auth/signin", "desktop")}
                  className="text-green-50/90 hover:text-white transition-colors text-sm"
                >
                  Iniciar Sesión
                </Link>
                <Link
                  href="/auth/signup"
                  onClick={() => trackNavigation("Registrarse", "/auth/signup", "desktop")}
                  className="bg-white/12 hover:bg-white/18 border border-white/15 px-4 py-2 rounded-full text-sm font-medium transition-colors shadow-sm"
                >
                  Registrarse
                </Link>
              </div>
            )}

            <a
              href="https://lufa.com.uy"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ir a lufa.com.uy"
              onClick={() => trackNavigation("LUFA external", "https://lufa.com.uy", "desktop")}
              className="h-8 w-8 md:h-9 md:w-9 rounded-md overflow-hidden bg-white/95 border border-white/30 shadow-md flex-shrink-0 ring-1 ring-white/10 transition-transform hover:scale-110"
            >
              <Image
                src="/lufa_icon.png"
                alt="Logo LUFA"
                width={36}
                height={36}
                className="h-full w-full object-cover"
                priority
              />
            </a>
          </div>

          {/* Mobile menu button */}
          <div className="min-[950px]:hidden flex items-center gap-3">
            <button
              ref={mobileMenuButtonRef}
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="inline-flex items-center justify-center p-2 rounded-full text-green-50/90 hover:text-white hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white/60"
            >
              <span className="sr-only">Abrir menú principal</span>
              {!isMenuOpen ? (
                <svg className="block h-6 w-6" stroke="currentColor" fill="none" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
                </svg>
              ) : (
                <svg className="block h-6 w-6" stroke="currentColor" fill="none" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              )}
            </button>
            <a
              href="https://lufa.com.uy"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Ir a lufa.com.uy"
              onClick={() => trackNavigation("LUFA external", "https://lufa.com.uy", "mobile")}
              className="h-8 w-8 rounded-md overflow-hidden bg-white/95 border border-white/30 shadow-md flex-shrink-0 ring-1 ring-white/10 transition-transform hover:scale-110"
            >
              <Image
                src="/lufa_icon.png"
                alt="Logo LUFA"
                width={32}
                height={32}
                className="h-full w-full object-cover"
                priority
              />
            </a>
          </div>
        </div>

        {/* Mobile menu */}
        {isMenuOpen && (
          <div className="min-[950px]:hidden">
            <div
              ref={mobileMenuRef}
              className="px-2 pt-2 mt-2 pb-3 space-y-1 sm:px-3 rounded-2xl border border-white/10 bg-blue-950 mb-3 shadow-[0_12px_32px_rgba(15,23,42,0.22)]"
            >
              {navigation.map((item) => (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`block px-3 py-2 rounded-xl text-base font-medium transition-colors ${
                    pathname === item.href
                      ? "bg-white/16 text-white"
                      : "text-green-50/90 hover:bg-white/10 hover:text-white"
                  }`}
                  onClick={() => {
                    trackNavigation(item.name, item.href, "mobile");
                    setIsMenuOpen(false);
                  }}
                >
                  <span>{item.name}</span>
                </Link>
              ))}

              {/* Mobile auth buttons */}
              {!user && (
                <div className="pt-4 pb-3 border-t border-white/10">
                  <div className="space-y-1">
                    <Link
                      href="/auth/signin"
                      className="block px-3 py-2 rounded-xl text-base font-medium text-green-50/90 hover:text-white hover:bg-white/10"
                      onClick={() => {
                        trackNavigation("Iniciar Sesión", "/auth/signin", "mobile");
                        setIsMenuOpen(false);
                      }}
                    >
                      Iniciar Sesión
                    </Link>
                    <Link
                      href="/auth/signup"
                      className="block px-3 py-2 rounded-xl text-base font-medium bg-white/12 border border-white/15 hover:bg-white/18"
                      onClick={() => {
                        trackNavigation("Registrarse", "/auth/signup", "mobile");
                        setIsMenuOpen(false);
                      }}
                    >
                      Registrarse
                    </Link>
                  </div>
                </div>
              )}

              {/* Mobile user menu */}
              {user && (
                <div className="pt-4 pb-3 border-t border-white/10">
                  <div className="flex items-center px-3">
                    <div className="w-8 h-8 bg-white/14 rounded-full flex items-center justify-center border border-white/15">
                      {user.name?.charAt(0).toUpperCase()}
                    </div>
                    <div className="ml-3">
                      <div className="text-base font-medium text-white">{user.name}</div>
                      <div className="text-sm font-medium text-green-100">{user.email}</div>
                    </div>
                  </div>
                  <div className="mt-3 space-y-1">
                    {" "}
                    <Link
                      href="/profile"
                      className="block px-3 py-2 rounded-xl text-base font-medium text-green-50/90 hover:text-white hover:bg-white/10"
                      onClick={() => {
                        trackNavigation("Mi Perfil", "/profile", "mobile");
                        setIsMenuOpen(false);
                      }}
                    >
                      Mi Perfil
                    </Link>
                    {user.role === "admin" && (
                      <Link
                        href="/admin#live-corrections"
                        className="flex items-center justify-between px-3 py-2 rounded-xl text-base font-medium text-green-50/90 hover:text-white hover:bg-white/10"
                        onClick={() => {
                          trackNavigation("Panel Admin", "/admin", "mobile");
                          setIsMenuOpen(false);
                        }}
                      >
                        <span>Panel Admin</span>
                        {pendingCorrectionInlineBadge}
                      </Link>
                    )}
                    {canViewPlayerRegistrations && (
                      <Link
                        href="/jugadores-inscriptos"
                        className="block px-3 py-2 rounded-xl text-base font-medium text-green-50/90 hover:text-white hover:bg-white/10"
                        onClick={() => {
                          trackNavigation("Jugadores Inscriptos", "/jugadores-inscriptos", "mobile");
                          setIsMenuOpen(false);
                        }}
                      >
                        Jugadores Inscriptos
                      </Link>
                    )}
                    {canViewAnalytics && (
                      <Link
                        href="/analytics"
                        className="block px-3 py-2 rounded-xl text-base font-medium text-green-50/90 hover:text-white hover:bg-white/10"
                        onClick={() => {
                          trackNavigation("Estadísticas explorables", "/analytics", "mobile");
                          setIsMenuOpen(false);
                        }}
                      >
                        Estadísticas explorables
                      </Link>
                    )}
                    <button
                      onClick={() => {
                        handleSignOut();
                        setIsMenuOpen(false);
                      }}
                      className="block w-full text-left px-3 py-2 rounded-xl text-base font-medium text-green-50/90 hover:text-white hover:bg-white/10"
                    >
                      Cerrar Sesión
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </nav>
  );
}

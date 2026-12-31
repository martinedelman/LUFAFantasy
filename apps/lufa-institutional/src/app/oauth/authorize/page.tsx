import type { Metadata } from "next";
import { AuthorizeApp } from "@/components/auth/AuthorizeApp";

export const metadata: Metadata = { title: "Autorizar aplicación | LUFA", robots: { index: false } };

export default function AuthorizePage() {
  return <AuthorizeApp />;
}

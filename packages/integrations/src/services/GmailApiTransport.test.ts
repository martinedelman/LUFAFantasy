import { afterEach, describe, expect, it, vi } from "vitest";
import { OAuth2Client } from "google-auth-library";
import { EmailService } from "./EmailService";

const message = { to: "destino@example.test", subject: "Hola", html: "<p>Hola</p>", text: "Hola" };

function configure() {
  vi.stubEnv("MAIL_PROVIDER", "gmail-api");
  vi.stubEnv("MAIL_FROM", "LUFA Flag <lufa@example.test>");
  vi.stubEnv("GOOGLE_GMAIL_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_GMAIL_CLIENT_SECRET", "secret");
  vi.stubEnv("GOOGLE_GMAIL_REFRESH_TOKEN", "refresh");
}

describe("envío por Gmail API", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("manda el mensaje MIME en base64url", async () => {
    configure();
    const request = vi.spyOn(OAuth2Client.prototype, "request").mockResolvedValue({ data: { id: "m1", threadId: "t1" } } as never);

    await expect(new EmailService().send(message)).resolves.toEqual({ messageId: "m1", threadId: "t1" });

    const { raw } = request.mock.calls[0]![0].data as { raw: string };
    const mime = Buffer.from(raw, "base64url").toString();
    expect(mime).toContain("To: destino@example.test");
    expect(mime).toContain("From: LUFA Flag <lufa@example.test>");
  });

  it("no propaga el error del cliente de Google, que puede traer el token", async () => {
    configure();
    vi.spyOn(OAuth2Client.prototype, "request").mockRejectedValue(Object.assign(new Error("Bearer secreto"), { response: { status: 401 } }));

    await expect(new EmailService().send(message)).rejects.toThrow(/^Falló el envío por Gmail API \(HTTP 401\)$/);
  });

  it("falla claro si falta configuración", async () => {
    configure();
    vi.stubEnv("GOOGLE_GMAIL_REFRESH_TOKEN", "");

    await expect(new EmailService().send(message)).rejects.toThrow("Gmail API requiere");
  });
});

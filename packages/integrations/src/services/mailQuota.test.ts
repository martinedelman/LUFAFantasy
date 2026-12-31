import { describe, expect, it, vi } from "vitest";
import { EmailService } from "./EmailService";
import { MAIL_LIMITS, memoryMailCounter, takeMailQuota } from "./mailQuota";

describe("topes de envío", () => {
  it("agotar los avisos no frena los códigos", async () => {
    const hit = memoryMailCounter();
    for (let i = 0; i < MAIL_LIMITS.notice; i++) expect(await takeMailQuota(hit, ["liga@example.test"], false)).toBe(true);
    expect(await takeMailQuota(hit, ["liga@example.test"], false)).toBe(false);
    expect(await takeMailQuota(hit, ["persona@example.test"], true)).toBe(true);
  });

  it("limita los códigos por destinatario sin importar mayúsculas", async () => {
    const hit = memoryMailCounter();
    for (let i = 0; i < MAIL_LIMITS.criticalPerRecipient; i++) await takeMailQuota(hit, ["a@example.test"], true);
    expect(await takeMailQuota(hit, [" A@Example.test "], true)).toBe(false);
  });

  it("al llegar al tope descarta el aviso y rechaza el código", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const service = new EmailService(async () => 1000);
    const message = { to: "a@example.test", subject: "s", html: "h", text: "t" };
    await expect(service.send(message)).resolves.toEqual({ skipped: true });
    await expect(service.send({ ...message, critical: true })).rejects.toThrow("límite diario");
  });
});

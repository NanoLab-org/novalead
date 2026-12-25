import { getTranslations } from "next-intl/server";
import { routing, type Locale } from "@/i18n/routing";

/**
 * Resend transport, called through its REST API with plain `fetch` — no SDK,
 * no SMTP. Nothing here ever throws or leaks Resend's error detail (or the API
 * key) to a caller: failures are logged server-side and reported as an opaque
 * `{ ok: false }`.
 *
 * Note on styling: the email bodies below use inline `style` attributes. Mail
 * clients strip <style> blocks and have no Tailwind, so inline is the only
 * thing that renders — the one place the project's no-inline-CSS rule cannot
 * apply.
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** Overridable via env; the FROM domain must be verified in Resend. */
const DEFAULT_TO = "contact@novalead.net";
const DEFAULT_FROM = "Novalead <noreply@novalead.net>";

export const contactToEmail = () => process.env.CONTACT_TO_EMAIL || DEFAULT_TO;
const contactFromEmail = () => process.env.CONTACT_FROM_EMAIL || DEFAULT_FROM;

/** The team reads the notification; it stays French regardless of the visitor. */
const NOTIFICATION_LOCALE = "fr" as const;

export type ContactType = "b2c" | "b2b";

/** Every field trimmed by the route; optional ones arrive as "". */
export interface ContactSubmission {
  type: ContactType;
  prenom: string;
  nom: string;
  email: string;
  telephone: string;
  formation: string;
  entreprise: string;
  secteur: string;
  nbPersonnes: string;
  domaine: string;
  message: string;
  locale: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escape first, then turn newlines into <br> so they survive without markup. */
function escapeMultiline(value: string): string {
  return escapeHtml(value).replace(/\n/g, "<br>");
}

export function resolveLocale(value: string | undefined): Locale {
  return routing.locales.includes(value as Locale)
    ? (value as Locale)
    : routing.defaultLocale;
}

export interface SendEmailArgs {
  to: string;
  replyTo: string;
  subject: string;
  html: string;
}

export interface SendEmailResult {
  ok: boolean;
  reason?: "missing_api_key" | "send_failed";
}

export async function sendEmail({
  to,
  replyTo,
  subject,
  html,
}: SendEmailArgs): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("RESEND_API_KEY is not set — email not sent.");
    return { ok: false, reason: "missing_api_key" };
  }

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: contactFromEmail(),
        to,
        reply_to: replyTo,
        subject,
        html,
      }),
    });

    if (!res.ok) {
      const detail = await res.text();
      console.error(`RESEND ERROR ${res.status}:`, detail);
      return { ok: false, reason: "send_failed" };
    }

    return { ok: true };
  } catch (error) {
    console.error("RESEND REQUEST FAILED:", error);
    return { ok: false, reason: "send_failed" };
  }
}

const EMPTY = "—";

function row(label: string, value: string): string {
  const safe = value.trim() ? escapeMultiline(value) : EMPTY;
  return `<tr>
    <td style="padding:8px 12px;border:1px solid #e5e5e5;background:#fafafa;font-weight:600;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td>
    <td style="padding:8px 12px;border:1px solid #e5e5e5;vertical-align:top">${safe}</td>
  </tr>`;
}

export function submitterName(s: ContactSubmission): string {
  const name =
    s.type === "b2c"
      ? `${s.prenom} ${s.nom}`.trim()
      : `${s.prenom} ${s.nom}`.trim() || s.entreprise;
  return name || s.email;
}

export function notificationSubject(s: ContactSubmission): string {
  if (s.type === "b2b") {
    const company = s.entreprise || submitterName(s);
    const domain = s.domaine ? ` (${s.domaine})` : "";
    return `[Novalead B2B] Nouvelle demande — ${company}${domain}`;
  }
  const formation = s.formation ? ` (${s.formation})` : "";
  return `[Novalead B2C] Nouvelle demande — ${submitterName(s)}${formation}`;
}

/**
 * The <select> fields post ids ("2", "fibre"), not labels. Resolve them against
 * the Formations catalog so the inbox reads a program name instead of a number.
 * Always in French: the notification is written for the team, whatever language
 * the visitor browsed in. Unknown ids fall through to the raw value.
 */
async function choiceLabels(s: ContactSubmission) {
  const tFormations = await getTranslations({ locale: NOTIFICATION_LOCALE, namespace: "Formations" });
  const tContact = await getTranslations({ locale: NOTIFICATION_LOCALE, namespace: "Contact" });

  const formationKey = `items.${s.formation}.titre`;
  const domaineKey = `categories.${s.domaine}.label`;

  return {
    formation: !s.formation
      ? ""
      : s.formation === "autre"
        ? tContact("formationOptions.autre")
        : tFormations.has(formationKey)
          ? tFormations(formationKey)
          : s.formation,
    domaine: !s.domaine
      ? ""
      : s.domaine === "multiple"
        ? tContact("domainOptions.multiple")
        : tFormations.has(domaineKey)
          ? tFormations(domaineKey)
          : s.domaine,
  };
}

export async function buildNotificationHtml(s: ContactSubmission): Promise<string> {
  const label = await choiceLabels(s);
  const rows =
    s.type === "b2c"
      ? [
          row("Type", "Particulier (B2C)"),
          row("Prénom", s.prenom),
          row("Nom", s.nom),
          row("Email", s.email),
          row("Téléphone", s.telephone),
          row("Formation souhaitée", label.formation),
          row("Message", s.message),
        ]
      : [
          row("Type", "Entreprise (B2B)"),
          row("Raison sociale", s.entreprise),
          row("Secteur", s.secteur),
          row("Contact", `${s.prenom} ${s.nom}`.trim()),
          row("Email", s.email),
          row("Téléphone", s.telephone),
          row("Personnes à former", s.nbPersonnes),
          row("Domaine", label.domaine),
          row("Besoin spécifique", s.message),
        ];

  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a">
  <h2 style="font-size:18px;margin:0 0 16px">Nouvelle demande de contact</h2>
  <table style="border-collapse:collapse;width:100%;max-width:640px">
    ${rows.join("\n    ")}
  </table>
  <p style="color:#777;font-size:12px;margin-top:16px">Langue du visiteur : ${escapeHtml(s.locale)} — répondez directement à cet email pour joindre le demandeur.</p>
</div>`;
}

export interface AutoReply {
  subject: string;
  html: string;
}

/** Acknowledgement to the submitter, in the locale they used on the site. */
export async function buildAutoReply(s: ContactSubmission): Promise<AutoReply> {
  const locale = resolveLocale(s.locale);
  const t = await getTranslations({ locale, namespace: "Contact.autoReply" });
  const name = escapeHtml(submitterName(s));

  return {
    subject: t("subject"),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1a1a1a;line-height:1.6"${locale === "ar" ? ' dir="rtl"' : ""}>
  <p>${t("greeting", { name })}</p>
  <p>${escapeMultiline(t("body"))}</p>
  <blockquote style="margin:16px 0;padding:12px 16px;border-${locale === "ar" ? "right" : "left"}:3px solid #e5e5e5;color:#555">${escapeMultiline(s.message)}</blockquote>
  <p>${escapeMultiline(t("signature"))}</p>
</div>`,
  };
}

import { NextRequest, NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  buildAutoReply,
  buildNotificationHtml,
  contactToEmail,
  notificationSubject,
  resolveLocale,
  sendEmail,
  type ContactSubmission,
  type ContactType,
} from "@/lib/mail";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(req: NextRequest) {
  // 1. Rate limit before anything else, so a flood costs nothing.
  const limit = rateLimit(clientIp(req));
  if (!limit.ok) {
    return NextResponse.json(
      { success: false, error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
    );
  }

  // 2. Parse.
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "invalid_json" }, { status: 400 });
  }

  // 3. Honeypot: fake success so bots don't retry, and send nothing.
  if (str(body.website)) {
    return NextResponse.json({ success: true });
  }

  // 4. Trim everything, then check the fields this form type requires.
  const type: ContactType = body.type === "b2b" ? "b2b" : "b2c";
  const submission: ContactSubmission = {
    type,
    prenom: str(type === "b2b" ? body.prenomContact : body.prenom),
    nom: str(type === "b2b" ? body.nomContact : body.nom),
    email: str(body.email),
    telephone: str(body.telephone),
    formation: str(body.formation),
    entreprise: str(body.entreprise),
    secteur: str(body.secteur),
    nbPersonnes: str(body.nbPersonnes),
    domaine: str(body.domaine),
    message: str(body.message),
    locale: resolveLocale(str(body.locale) || undefined),
  };

  const required =
    type === "b2b"
      ? [submission.entreprise, submission.prenom, submission.nom, submission.email, submission.telephone, submission.message]
      : [submission.prenom, submission.nom, submission.email, submission.message];

  if (required.some((v) => !v)) {
    return NextResponse.json({ success: false, error: "missing_fields" }, { status: 400 });
  }

  // 5. Validate the email.
  if (!EMAIL_RE.test(submission.email)) {
    return NextResponse.json({ success: false, error: "invalid_email" }, { status: 400 });
  }

  // 6. Notify the team; replying from the inbox reaches the submitter.
  const notification = await sendEmail({
    to: contactToEmail(),
    replyTo: submission.email,
    subject: notificationSubject(submission),
    html: await buildNotificationHtml(submission),
  });

  if (!notification.ok) {
    // Detail is already logged in sendEmail; stay opaque to the client.
    return NextResponse.json({ success: false, error: "send_failed" }, { status: 502 });
  }

  // 7. Acknowledge the submitter in their own locale. Best-effort: the team has
  //    the lead either way, so a failure here must not fail the submission.
  try {
    const autoReply = await buildAutoReply(submission);
    await sendEmail({
      to: submission.email,
      replyTo: contactToEmail(),
      subject: autoReply.subject,
      html: autoReply.html,
    });
  } catch (error) {
    console.error("AUTO-REPLY FAILED:", error);
  }

  return NextResponse.json({ success: true });
}



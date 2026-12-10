import { Resend } from "resend";
import { logger } from "./logger";

const APP_URL = process.env.APP_URL ?? "https://pbclubladder.com";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@example.com";
const FROM_EMAIL = process.env.FROM_EMAIL ?? "PB Club Ladder <noreply@pbclubladder.com>";
const REPLY_TO = process.env.REPLY_TO_EMAIL ?? "info@pbclubladder.com";
const CLUB_NAME = "PB Club Ladder";

interface EmailPayload {
  // Club the email is about: shown as "<club> via PB Club Ladder". The sending address stays ours.
  fromName?: string | null;
  to: string | string[];
  subject: string;
  html: string;
}

// "Body Kinetics Sports Club via PB Club Ladder <noreply@...>". Only the display name changes.
function fromFor(clubName?: string | null): string {
  const name = (clubName ?? "").replace(/[\r\n"<>\\,;:@]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) return FROM_EMAIL;
  const address = /<([^>]+)>/.exec(FROM_EMAIL)?.[1] ?? FROM_EMAIL;
  return `"${name} via ${CLUB_NAME}" <${address}>`;
}

function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  return new Resend(apiKey);
}

async function sendEmail(payload: EmailPayload): Promise<void> {
  // Made-up addresses (demo leagues, tests) can never receive mail: skip them.
  const real = (Array.isArray(payload.to) ? payload.to : [payload.to]).filter((e) => e && !/\.test$/i.test(e));
  if (real.length === 0) return;
  payload = { ...payload, to: real };
  const resend = getResend();
  if (!resend) {
    logger.warn({ to: payload.to, subject: payload.subject }, "RESEND_API_KEY not set, email not sent");
    return;
  }
  try {
    const { error } = await resend.emails.send({
      from: fromFor(payload.fromName),
      replyTo: REPLY_TO,
      to: Array.isArray(payload.to) ? payload.to : [payload.to],
      subject: payload.subject,
      html: payload.html,
    });
    if (error) {
      logger.error({ err: error, subject: payload.subject }, "Failed to send email");
    }
  } catch (err) {
    logger.error({ err }, "Error sending email");
  }
}

function escapeHtml(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function baseTemplate(content: string, ctaText?: string, ctaUrl?: string): string {
  const cta = ctaText && ctaUrl
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0"><tr><td align="center" bgcolor="#16a34a" style="border-radius:8px"><a href="${ctaUrl}" style="display:inline-block;background:#16a34a;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">${ctaText}</a></td></tr></table>`
    : "";
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f5f7f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f5f7f6;padding:32px 16px"><tr><td align="center">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08)">
    <tr><td style="background:linear-gradient(135deg,#16a34a,#15803d);padding:28px 32px;text-align:center">
      <div style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:0.3px">${CLUB_NAME}</div>
    </td></tr>
    <tr><td style="padding:32px;font-size:15px;line-height:1.6;color:#1f2937">
      ${content}
      ${cta}
    </td></tr>
    <tr><td style="padding:18px 32px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;text-align:center">
      You're receiving this email from ${CLUB_NAME}. If this wasn't meant for you, you can safely ignore it.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

export async function sendVerificationEmail(to: string, token: string): Promise<void> {
  const url = `${APP_URL}/verify-email?token=${token}`;
  sendEmail({
    to,
    subject: "Verify your email — Pickleball Club Ladder",
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:22px;color:#111827">Verify your email</h2>
<p style="margin:0 0 16px;color:#4b5563">Click the button below to verify your email address and unlock all features.</p>
<p style="margin:0 0 8px;color:#6b7280;font-size:13px">This link expires in 24 hours.</p>`,
      "Verify Email",
      url
    ),
  });
}

export async function sendTeamInvitationEmail(to: string, inviterName: string, teamName: string, seasonName: string): Promise<void> {
  const redirect = encodeURIComponent("/team");
  const emailParam = encodeURIComponent(to);
  const ctaUrl = `${APP_URL}/register?redirect=${redirect}&email=${emailParam}`;
  sendEmail({
    to,
    subject: `You've been invited to join a team on the Pickleball Ladder`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:22px;color:#111827">You're invited to join a team!</h2>
<p style="margin:0 0 12px"><strong>${escapeHtml(inviterName)}</strong> has invited you to form a team called <strong>${escapeHtml(teamName)}</strong> for the <strong>${escapeHtml(seasonName)}</strong> season.</p>
<p style="margin:0 0 8px;color:#4b5563">Click below to create your account — you'll be taken straight to the invitation so you can accept and start competing.</p>`,
      "View Invitation",
      ctaUrl
    ),
  });
}

export async function sendExistingUserInvitationEmail(to: string, inviterName: string, teamName: string, seasonName: string): Promise<void> {
  sendEmail({
    to,
    subject: `You've been invited to join a team on PB Club Ladder`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:22px;color:#111827">You're invited to join a team!</h2>
<p style="margin:0 0 12px"><strong>${escapeHtml(inviterName)}</strong> has invited you to form a team called <strong>${escapeHtml(teamName)}</strong> for the <strong>${escapeHtml(seasonName)}</strong> season.</p>
<p style="margin:0 0 8px;color:#4b5563">Log in to accept your invitation and start competing.</p>`,
      "Log In to Accept",
      `${APP_URL}/login?redirect=${encodeURIComponent("/team")}`
    ),
  });
}

export async function sendInvitationAcceptedEmail(to: string, partnerName: string, teamName: string): Promise<void> {
  sendEmail({
    to,
    subject: `${partnerName} accepted your team invitation!`,
    html: baseTemplate(`<p>${partnerName} accepted your invitation! Your team <strong>${teamName}</strong> is now active and placed on the ladder.</p>`, "View Team", `${APP_URL}/team`),
  });
}

export async function sendInvitationDeclinedEmail(to: string, partnerName: string): Promise<void> {
  sendEmail({
    to,
    subject: `${partnerName} declined your team invitation`,
    html: baseTemplate(`<p>${partnerName} declined your invitation. You can invite another player to form a team.</p>`, "Find a Partner", `${APP_URL}/team`),
  });
}

export async function sendChallengeReceivedEmail(to: string | string[], challengerTeam: string, challengerPos: number, challengedPos: number, challengeId: string): Promise<void> {
  sendEmail({
    to,
    subject: `${challengerTeam} has challenged your team!`,
    html: baseTemplate(
      `<p><strong>${challengerTeam}</strong> (Position #${challengerPos}) has challenged your team (Position #${challengedPos}). Accept or decline within 48 hours.</p>`,
      "View Challenge",
      `${APP_URL}/challenges/${challengeId}`
    ),
  });
}

export async function sendChallengeAcceptedEmail(to: string | string[], challengedTeam: string, challengeId: string): Promise<void> {
  sendEmail({
    to,
    subject: `${challengedTeam} accepted your challenge!`,
    html: baseTemplate(`<p>${challengedTeam} accepted your challenge! Please submit your availability to schedule the match.</p>`, "Submit Availability", `${APP_URL}/availability/${challengeId}`),
  });
}

export async function sendChallengeDeclinedEmail(to: string | string[], challengedTeam: string): Promise<void> {
  sendEmail({ to, subject: `${challengedTeam} declined your challenge`, html: baseTemplate(`<p>${challengedTeam} declined your challenge. You are free to send a new challenge.</p>`, "Challenge a Team", `${APP_URL}/challenge`) });
}

export async function sendAvailabilitySubmittedEmail(to: string | string[], teamName: string, challengeId: string): Promise<void> {
  sendEmail({
    to,
    subject: `${teamName} submitted their availability`,
    html: baseTemplate(`<p>${teamName} has submitted their availability. Please submit your availability so we can find a common time.</p>`, "Submit Availability", `${APP_URL}/availability/${challengeId}`),
  });
}

function formatEmailDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

function formatEmailTime(timeStr: string): string {
  const [h] = timeStr.split(":");
  const hour = parseInt(h, 10);
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

export async function sendCommonAvailabilityEmail(to: string | string[], slots: Array<{ date: string; times: string[] }>, challengeId: string): Promise<void> {
  const dateBlocks = slots.map(s => {
    const pills = s.times.map(t =>
      `<span style="display:inline-block;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;padding:6px 14px;border-radius:20px;font-size:14px;font-weight:500">${formatEmailTime(t)}</span>`
    ).join(" ");
    return `<div style="margin-bottom:20px">
  <div style="font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;color:#16a34a;margin-bottom:10px">${formatEmailDate(s.date)}</div>
  <div style="display:flex;flex-wrap:wrap;gap:8px">${pills}</div>
</div>`;
  }).join("");

  sendEmail({
    to,
    subject: `Common availability found — book your court!`,
    html: baseTemplate(
      `<h2 style="margin:0 0 8px;font-size:20px;color:#111827">Common availability found!</h2>
<p style="margin:0 0 24px;color:#4b5563">Both teams are free at these times. Head to the app to pick a slot and confirm your match.</p>
${dateBlocks}`,
      "Book Match",
      `${APP_URL}/challenges/${challengeId}`
    ),
  });
}

export async function sendNoCommonAvailabilityEmail(to: string | string[], team1Players: string, team2Players: string): Promise<void> {
  sendEmail({
    to,
    subject: `No common availability found — please coordinate directly`,
    html: baseTemplate(`<p>No overlapping time slots were found. Contact each other to arrange a match.</p><p><strong>Team 1:</strong> ${team1Players}</p><p><strong>Team 2:</strong> ${team2Players}</p>`),
  });
}

export async function sendMatchScheduledEmail(to: string | string[], date: string, time: string, location: string, team1: string, team2: string): Promise<void> {
  sendEmail({
    to,
    subject: `Match confirmed — ${date} at ${time}, ${location}`,
    html: baseTemplate(`<p>Your match has been confirmed!</p><ul><li><strong>Date:</strong> ${date}</li><li><strong>Time:</strong> ${time}</li><li><strong>Location:</strong> ${location}</li><li><strong>Teams:</strong> ${team1} vs ${team2}</li></ul>`),
  });
}

export async function sendScoreSubmittedEmail(to: string | string[], submittingTeam: string, scoreStr: string, matchId: string): Promise<void> {
  sendEmail({
    to,
    subject: `Please confirm the match score`,
    html: baseTemplate(
      `<p>${submittingTeam} entered the following score: ${scoreStr}. You have 48 hours to confirm or dispute. After 48 hours it will auto-confirm.</p>`,
      "View Score",
      `${APP_URL}/matches/${matchId}`
    ),
  });
}

export async function sendScoreConfirmedEmail(to: string | string[], winner: string, scoreStr: string, matchId: string): Promise<void> {
  sendEmail({
    to,
    subject: `Match result confirmed — rankings updated`,
    html: baseTemplate(`<p>Match result confirmed. Winner: <strong>${winner}</strong>. Score: ${scoreStr}. Rankings have been updated.</p>`, "View Match", `${APP_URL}/matches/${matchId}`),
  });
}

export async function sendScoreAutoConfirmedEmail(to: string | string[], winner: string, scoreStr: string, matchId: string): Promise<void> {
  sendEmail({
    to,
    subject: `Match result auto-confirmed after 48 hours`,
    html: baseTemplate(`<p>Match result auto-confirmed. Winner: <strong>${winner}</strong>. Score: ${scoreStr}. Rankings have been updated.</p>`, "View Match", `${APP_URL}/matches/${matchId}`),
  });
}

export async function sendDisputeFiledEmail(team1: string, team2: string, scoreStr: string, reason: string, disputeId: string, contacts: string): Promise<void> {
  sendEmail({
    to: ADMIN_EMAIL,
    subject: `Score dispute filed — action required`,
    html: baseTemplate(
      `<p>A score dispute has been filed.</p><ul><li><strong>Teams:</strong> ${team1} vs ${team2}</li><li><strong>Score:</strong> ${scoreStr}</li><li><strong>Reason:</strong> ${reason}</li><li><strong>Contacts:</strong> ${contacts}</li></ul>`,
      "Resolve Dispute",
      `${APP_URL}/admin/disputes`
    ),
  });
}

export async function sendDisputeResolvedEmail(to: string | string[], decision: string, matchId: string): Promise<void> {
  sendEmail({
    to,
    subject: `Your match dispute has been resolved`,
    html: baseTemplate(`<p>Your match dispute has been resolved by the admin. Decision: ${decision}.</p>`, "View Match", `${APP_URL}/matches/${matchId}`),
  });
}

export async function sendInactivityDropEmail(to: string | string[], oldPos: number, newPos: number): Promise<void> {
  sendEmail({
    to,
    subject: `Your team dropped 1 spot due to inactivity`,
    html: baseTemplate(`<p>Your team has not played a match in 14 days and has dropped from position #${oldPos} to position #${newPos}. Challenge a team to stay competitive!</p>`, "Challenge a Team", `${APP_URL}/challenge`),
  });
}

export async function sendChallengeExpiredEmail(to: string | string[], challengedTeam: string): Promise<void> {
  sendEmail({
    to,
    subject: `Your challenge expired — no response received`,
    html: baseTemplate(`<p>${challengedTeam} did not respond within 48 hours. You are free to send a new challenge.</p>`, "Challenge a Team", `${APP_URL}/challenge`),
  });
}

export async function sendPaymentReminderEmail(to: string | string[], teamName: string, daysLeft: number, teamId: string): Promise<void> {
  sendEmail({
    to,
    subject: `Reminder: pay your entry fee for "${teamName}"`,
    html: baseTemplate(
      `<p>Your team "${teamName}" still has an unpaid entry fee. Both teammates must pay within <strong>${daysLeft} day${daysLeft === 1 ? "" : "s"}</strong> or the team will be auto-dissolved.</p>`,
      "Pay Now",
      `${APP_URL}/team`
    ),
  });
}

export async function sendTeamAutoDissolvedEmail(to: string | string[], teamName: string): Promise<void> {
  sendEmail({
    to,
    subject: `Team "${teamName}" was dissolved (unpaid entry fee)`,
    html: baseTemplate(
      `<p>Your team "${teamName}" was dissolved because the entry fee was not paid within 5 days of the team being formed. If anyone had paid, that payment has been refunded to their card. You're welcome to form a new team any time.</p>`,
      "Back to App",
      `${APP_URL}/`
    ),
  });
}

export async function sendTeamWithdrawnEmail(to: string | string[], teamName: string, withdrawerName: string, refundAmountCents: number | null): Promise<void> {
  const refundLine = refundAmountCents != null && refundAmountCents > 0
    ? `<p>Your entry fee of $${(refundAmountCents / 100).toFixed(2)} has been refunded to your card and should appear in 5–10 business days.</p>`
    : "";
  sendEmail({
    to,
    subject: `Your teammate withdrew — team "${teamName}" dissolved`,
    html: baseTemplate(
      `<p>${withdrawerName} has withdrawn from your team "${teamName}", so the team has been dissolved.</p>${refundLine}<p>You're welcome to form a new team any time.</p>`,
      "Back to App",
      `${APP_URL}/`
    ),
  });
}

export async function sendWithdrawalConfirmationEmail(to: string, teamName: string, refundAmountCents: number | null): Promise<void> {
  const refundLine = refundAmountCents != null && refundAmountCents > 0
    ? `<p>Your entry fee of $${(refundAmountCents / 100).toFixed(2)} has been refunded to your card and should appear in 5–10 business days.</p>`
    : "";
  sendEmail({
    to,
    subject: `You withdrew from team "${teamName}"`,
    html: baseTemplate(
      `<p>You've successfully withdrawn from team "${teamName}". The team has been dissolved.</p>${refundLine}`,
      "Back to App",
      `${APP_URL}/`
    ),
  });
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  await sendEmail({
    to,
    subject: `Reset your Pickleball Club Ladder password`,
    html: baseTemplate(
      `<p>We received a request to reset your password. Click the button below to choose a new one. This link expires in 1 hour.</p><p style="color:#6b7280;font-size:13px">If you didn't request this, you can safely ignore this email — your password won't change.</p>`,
      "Reset Password",
      resetUrl
    ),
  });
}

export async function sendNoTeamNudgeEmail(to: string, firstName: string, emailVerified = false): Promise<void> {
  const name = escapeHtml(firstName || "there");
  const allSteps = [
    ...(!emailVerified ? [{ n: "1", title: "Verify your email", body: `Check your inbox for a verification email from us and click the link to activate your account. Can't find it? <a href="${APP_URL}/login" style="color:#16a34a;font-weight:600">Log in</a> and request a new one.` }] : []),
    { n: String(!emailVerified ? 2 : 1), title: "Find a ladder", body: `Browse available ladders at <a href="${APP_URL}/ladders" style="color:#16a34a;font-weight:600">pbclubladder.com/ladders</a> and pick the one that matches your level and schedule.` },
    { n: String(!emailVerified ? 3 : 2), title: "Invite your partner", body: `Head to <a href="${APP_URL}/team" style="color:#16a34a;font-weight:600">My Team</a>, enter your partner's name and email, and send the invite. They'll get an email with a link to accept.` },
    { n: String(!emailVerified ? 4 : 3), title: "Pay the entry fee", body: "Once your partner accepts, both teammates pay the entry fee through the app. Your team is then placed on the ladder and ready to compete." },
    { n: String(!emailVerified ? 5 : 4), title: "Start challenging", body: "Challenge any team ranked 1–3 spots above you. Win and you take their spot. Climb your way to #1!" },
  ];
  const steps = allSteps;

  const stepsHtml = steps.map(s =>
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:20px;width:100%"><tr>
      <td valign="top" style="width:36px;padding-right:12px">
        <div style="width:28px;height:28px;background:#16a34a;color:#fff;border-radius:50%;font-weight:700;font-size:13px;line-height:28px;text-align:center">${s.n}</div>
      </td>
      <td valign="top">
        <div style="font-weight:600;color:#111827;margin-bottom:3px">${s.title}</div>
        <div style="color:#4b5563;font-size:14px;line-height:1.5">${s.body}</div>
      </td>
    </tr></table>`
  ).join("");

  sendEmail({
    to,
    subject: `Ready to compete? Here's how to get started`,
    html: baseTemplate(
      `<h2 style="margin:0 0 6px;font-size:22px;color:#111827">Hey ${name}, you're almost there!</h2>
<p style="margin:0 0 24px;color:#4b5563">Your account is set up — now it's time to find a partner and get on the ladder. Here's how:</p>
<h3 style="margin:0 0 16px;font-size:16px;color:#111827;border-bottom:1px solid #e5e7eb;padding-bottom:10px">Getting started</h3>
${stepsHtml}
<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:14px 18px;margin-top:8px">
  <strong style="color:#166534">Questions?</strong>
  <span style="color:#166534;font-size:14px"> Reply to this email and we'll help you out.</span>
</div>`,
      "Find a Ladder",
      `${APP_URL}/ladders`
    ),
  });
}

export async function sendLadderWelcomeEmail(
  to: string | string[],
  teamName: string,
  ladderName: string,
  position: number,
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  requiresPayment: boolean,
): Promise<void> {
  const fmt = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  };
  const dateRange = startDate && endDate ? `${fmt(startDate)} – ${fmt(endDate)}` : null;

  const paymentNote = requiresPayment
    ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:14px 18px;margin-bottom:24px">
        <strong style="color:#92400e">⚠️ Action required:</strong>
        <span style="color:#78350f"> Both teammates must pay the entry fee before your team can send challenges. Head to <a href="${APP_URL}/team" style="color:#92400e">My Team</a> to pay.</span>
      </div>`
    : "";

  const steps = [
    { n: "1", title: "Challenge a team", body: "Pick any team ranked 1–3 spots above you on the leaderboard and send a challenge. They have <strong>48 hours</strong> to accept or decline." },
    { n: "2", title: "Submit availability", body: "Once accepted, both teams submit their available dates &amp; times. The app finds overlapping slots so you can agree on a time." },
    { n: "3", title: "Play your match", body: "Best of 5 games to 11 (win by 2). First team to win 3 games takes the match." },
    { n: "4", title: "Record the score", body: "The winning team enters the score in the app. The losing team has <strong>48 hours to confirm</strong>. After that it auto-confirms." },
    { n: "5", title: "Climb the ladder", body: "Beat a higher-ranked team and you swap positions. Keep challenging to reach #1!" },
  ];

  const stepsHtml = steps.map(s =>
    `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:20px;width:100%"><tr>
      <td valign="top" style="width:36px;padding-right:12px">
        <div style="width:28px;height:28px;background:#16a34a;color:#fff;border-radius:50%;font-weight:700;font-size:13px;line-height:28px;text-align:center">${s.n}</div>
      </td>
      <td valign="top">
        <div style="font-weight:600;color:#111827;margin-bottom:3px">${s.title}</div>
        <div style="color:#4b5563;font-size:14px;line-height:1.5">${s.body}</div>
      </td>
    </tr></table>`
  ).join("");

  sendEmail({
    to,
    subject: `You're on the ladder — here's how to play`,
    html: baseTemplate(
      `<h2 style="margin:0 0 6px;font-size:22px;color:#111827">Welcome to the ladder, ${escapeHtml(teamName)}!</h2>
<p style="margin:0 0 20px;color:#4b5563">You've successfully registered for the <strong>${escapeHtml(ladderName)}</strong> ladder at position <strong>#${position}</strong>.${dateRange ? ` Season runs <strong>${dateRange}</strong>.` : ""}</p>
${paymentNote}
<h3 style="margin:0 0 16px;font-size:16px;color:#111827;border-bottom:1px solid #e5e7eb;padding-bottom:10px">How it works</h3>
${stepsHtml}
<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:14px 18px;margin-top:8px">
  <strong style="color:#166534">Good luck!</strong>
  <span style="color:#166534;font-size:14px"> Challenge often — teams that don't play a match in 14 days drop one spot automatically. Stay active to keep your ranking!</span>
</div>`,
      "View Leaderboard",
      `${APP_URL}/leaderboard`
    ),
  });
}

export async function sendAdminRemovedTeamEmail(to: string | string[], teamName: string, refundAmountCents: number | null): Promise<void> {
  const refundLine = refundAmountCents != null && refundAmountCents > 0
    ? `<p>Your entry fee of $${(refundAmountCents / 100).toFixed(2)} has been refunded to your card and should appear in 5–10 business days.</p>`
    : "";
  sendEmail({
    to,
    subject: `Your team "${teamName}" was removed by an administrator`,
    html: baseTemplate(
      `<p>An administrator has removed your team "${teamName}" from the ladder.</p>${refundLine}<p>If you have questions, please contact the ladder organizer.</p>`,
      "Back to App",
      `${APP_URL}/`
    ),
  });
}

// ── Club emails ───────────────────────────────────────────────────────────────

export async function sendClubApplicationReceivedEmail(club: { name: string; contactName: string; contactEmail: string; city?: string | null; state?: string | null }): Promise<void> {
  const adminEmail = process.env.ADMIN_EMAIL ?? "admin@example.com";
  sendEmail({
    to: adminEmail,
    subject: `New club application: ${club.name}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 16px;font-size:22px;color:#111827">New Club Application</h2>
<p><strong>${escapeHtml(club.name)}</strong> has applied to join PB Club Ladder.</p>
<ul style="color:#4b5563;line-height:2">
  <li><strong>Contact:</strong> ${escapeHtml(club.contactName)} (${escapeHtml(club.contactEmail)})</li>
  <li><strong>Location:</strong> ${escapeHtml([club.city, club.state].filter(Boolean).join(", ") || "—")}</li>
</ul>
<p>Review and approve or reject the application in your admin panel.</p>`,
      "Review Application",
      `${APP_URL}/admin`
    ),
  });
}

export async function sendClubApprovedEmail(club: { name: string; contactName: string; contactEmail: string; slug: string }, tempPassword: string | null): Promise<void> {
  const firstName = escapeHtml(club.contactName.split(" ")[0] ?? club.contactName);
  const passwordLine = tempPassword
    ? `<p style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:14px 18px;color:#166534"><strong>Temporary password:</strong> <code style="font-size:15px">${escapeHtml(tempPassword)}</code><br><span style="font-size:13px">Please change it after your first login.</span></p>`
    : `<p>Log in with your existing PB Club Ladder account.</p>`;
  sendEmail({
    to: club.contactEmail,
    subject: `Your club "${club.name}" has been approved!`,
    html: baseTemplate(
      `<h2 style="margin:0 0 16px;font-size:22px;color:#111827">Welcome to PB Club Ladder, ${firstName}!</h2>
<p>Great news — <strong>${escapeHtml(club.name)}</strong> has been approved. Your club page is now live at:</p>
<p style="font-size:16px;font-weight:600;color:#16a34a">${APP_URL}/clubs/${escapeHtml(club.slug)}</p>
${passwordLine}
<p>Log in to create your first ladder, invite players, and start competing.</p>`,
      "Go to your club",
      `${APP_URL}/clubs/${club.slug}`
    ),
  });
}

export async function sendClubRejectedEmail(club: { name: string; contactName: string; contactEmail: string }): Promise<void> {
  const firstName = escapeHtml(club.contactName.split(" ")[0] ?? club.contactName);
  sendEmail({
    to: club.contactEmail,
    subject: `Update on your PB Club Ladder application`,
    html: baseTemplate(
      `<h2 style="margin:0 0 16px;font-size:22px;color:#111827">Hi ${firstName},</h2>
<p>Thank you for your interest in PB Club Ladder. After reviewing your application for <strong>${escapeHtml(club.name)}</strong>, we're not able to approve it at this time.</p>
<p>If you have questions or would like to discuss further, please reply to this email.</p>`,
    ),
  });
}

// ── MLP leagues ──────────────────────────────────────────────────────────────

interface MlpSignupInfo {
  eventId: string; leagueName: string; clubName: string; teamName: string; captainName: string;
  players: { firstName: string; lastName: string; gender: string; isCaptain?: boolean }[];
  firstDate?: string | null; startTime?: string | null; location?: string | null;
  teamCount: number; maxTeams?: number | null;
  waitlistPosition?: number | null;
  addedByClub?: boolean;
}

// Whether this server can send email at all (no key, no email). Safe to expose: it is a yes/no.
export const emailConfigured = (): boolean => !!process.env.RESEND_API_KEY;

function mlpRosterHtml(players: MlpSignupInfo["players"]): string {
  const rows = players.map((p) =>
    `<li>${escapeHtml(`${p.firstName} ${p.lastName}`)} (${p.gender === "M" ? "man" : "woman"}${p.isCaptain ? ", captain" : ""})</li>`).join("");
  return `<ul style="margin:8px 0 16px;padding-left:20px">${rows}</ul>`;
}

function mlpWhenHtml(i: MlpSignupInfo): string {
  const parts = [
    i.firstDate ? `First week: ${formatEmailDate(i.firstDate)}` : null,
    i.startTime ? `Start time: ${escapeHtml(i.startTime)}` : null,
    i.location ? `Where: ${escapeHtml(i.location)}` : null,
  ].filter(Boolean);
  return parts.length ? `<p>${parts.join("<br>")}</p>` : "";
}

export async function sendMlpSignupConfirmationEmail(to: string, i: MlpSignupInfo): Promise<void> {
  if (i.waitlistPosition) {
    await sendEmail({
    fromName: i.clubName,
      to,
      subject: `You are on the waiting list: ${i.leagueName}`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">Your team is on the waiting list</h2>
         <p><strong>${escapeHtml(i.leagueName)}</strong> at ${escapeHtml(i.clubName)} is full. <strong>${escapeHtml(i.teamName)}</strong> is number ${i.waitlistPosition} on the waiting list.</p>
         <p>If a spot opens, the first team on the list gets it automatically and its captain receives an email. There is nothing to pay for now.</p>
         <p style="margin-bottom:0">Your roster:</p>
         ${mlpRosterHtml(i.players)}
         <p>You can change your roster or leave the waiting list on the league page.</p>`,
        "Open the league", `${APP_URL}/mlp/${i.eventId}`,
      ),
    });
    return;
  }
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `Your team ${i.teamName} is signed up: ${i.leagueName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">Your team is signed up</h2>
       <p>${i.addedByClub ? "The club added your team. " : ""}<strong>${escapeHtml(i.teamName)}</strong> is registered for <strong>${escapeHtml(i.leagueName)}</strong> at ${escapeHtml(i.clubName)}.</p>
       ${mlpWhenHtml(i)}
       <p style="margin-bottom:0">Your roster:</p>
       ${mlpRosterHtml(i.players)}
       <p>You can change your roster or withdraw your team on the league page until the club publishes the schedule. After that, ask the club.</p>
       <p>As captain, you enter the scores after each match, logged in with this email. Your players see the team and the next match when they log in with the email you entered for them.</p>
       <p>Entry fees are handled directly by the club. Your team is added to the schedule once the club has marked every player as paid.</p>`,
      "Open the league", `${APP_URL}/mlp/${i.eventId}`,
    ),
  });
}

export async function sendMlpSignupAdminEmail(to: string[], i: MlpSignupInfo): Promise<void> {
  if (to.length === 0) return;
  if (i.waitlistPosition) {
    await sendEmail({
    fromName: i.clubName,
      to,
      subject: `Waiting list for ${i.leagueName}: ${i.teamName} (number ${i.waitlistPosition})`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">A team joined the waiting list</h2>
         <p><strong>${escapeHtml(i.leagueName)}</strong> is full. <strong>${escapeHtml(i.teamName)}</strong> is number ${i.waitlistPosition} on the waiting list.</p>
         <p style="margin-bottom:0">Captain: ${escapeHtml(i.captainName)}. Roster:</p>
         ${mlpRosterHtml(i.players)}
         <p>The first team on the list moves in automatically when a team is removed or when you raise the maximum.</p>`,
        "Open the league", `${APP_URL}/mlp/${i.eventId}`,
      ),
    });
    return;
  }
  const count = i.maxTeams ? `${i.teamCount} of ${i.maxTeams} teams` : `${i.teamCount} ${i.teamCount === 1 ? "team" : "teams"}`;
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `New team in ${i.leagueName}: ${i.teamName} (${count})`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">A team signed up</h2>
       <p><strong>${escapeHtml(i.teamName)}</strong> signed up for <strong>${escapeHtml(i.leagueName)}</strong>. The league now has ${count}.</p>
       <p style="margin-bottom:0">Captain: ${escapeHtml(i.captainName)}. Roster:</p>
       ${mlpRosterHtml(i.players)}
       <p>Player emails are on the Teams tab of the league page. No payment was taken on the site.</p>`,
      "Open the league", `${APP_URL}/mlp/${i.eventId}`,
    ),
  });
}

export async function sendMlpTeamLeftAdminEmail(to: string[], i: { eventId: string; leagueName: string; clubName?: string; teamName: string; captainName: string }): Promise<void> {
  if (to.length === 0) return;
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `Team withdrew from ${i.leagueName}: ${i.teamName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">A team withdrew</h2>
       <p>${escapeHtml(i.captainName)} withdrew <strong>${escapeHtml(i.teamName)}</strong> from <strong>${escapeHtml(i.leagueName)}</strong>. Its spot is open again.</p>`,
      "Open the league", `${APP_URL}/mlp/${i.eventId}`,
    ),
  });
}

export async function sendMlpSpotOpenedEmail(to: string, i: { eventId: string; leagueName: string; clubName: string; teamName: string }): Promise<void> {
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `A spot opened: ${i.teamName} is in ${i.leagueName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">A spot opened: your team is in</h2>
       <p>A spot opened in <strong>${escapeHtml(i.leagueName)}</strong> at ${escapeHtml(i.clubName)}, and <strong>${escapeHtml(i.teamName)}</strong> was first on the waiting list. Your team now has the spot.</p>
       <p>Entry fees are handled directly by the club. Your team is added to the schedule once the club has marked every player as paid.</p>
       <p>If you no longer want the spot, please withdraw your team on the league page so the next team can have it.</p>`,
      "Open the league", `${APP_URL}/mlp/${i.eventId}`,
    ),
  });
}

export async function sendMlpSpotFilledAdminEmail(to: string[], i: { eventId: string; leagueName: string; clubName?: string; teamName: string; captainName: string }): Promise<void> {
  if (to.length === 0) return;
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `Waiting list: ${i.teamName} moved into ${i.leagueName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">A team moved in from the waiting list</h2>
       <p>A spot opened in <strong>${escapeHtml(i.leagueName)}</strong>. <strong>${escapeHtml(i.teamName)}</strong> (captain: ${escapeHtml(i.captainName)}) was first on the waiting list and now has the spot. The captain was told by email.</p>
       <p>Its players are not marked as paid yet.</p>`,
      "Open the league", `${APP_URL}/mlp/${i.eventId}`,
    ),
  });
}

// ── MLP: players looking for a team ──────────────────────────────────────────

interface MlpLeagueRef { eventId: string; leagueName: string; clubName?: string }
const mlpLeagueUrl = (i: MlpLeagueRef) => `${APP_URL}/mlp/${i.eventId}`;

export async function sendMlpFreeAgentAdminEmail(to: string[], i: MlpLeagueRef & { playerName: string; gender: string; level: string; note?: string | null }): Promise<void> {
  if (to.length === 0) return;
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `Player looking for a team in ${i.leagueName}: ${i.playerName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">A player is looking for a team</h2>
       <p><strong>${escapeHtml(i.playerName)}</strong> (${i.gender === "M" ? "man" : "woman"}, level ${escapeHtml(i.level)}) would like to play in <strong>${escapeHtml(i.leagueName)}</strong> and has no team.</p>
       ${i.note ? `<p>Their note: ${escapeHtml(i.note)}</p>` : ""}
       <p>You can place the player on a team from the Teams tab. Captains can also invite the player themselves.</p>`,
      "Open the league", mlpLeagueUrl(i),
    ),
  });
}

export async function sendMlpTeamInviteEmail(to: string, i: MlpLeagueRef & { teamName: string; captainName: string }): Promise<void> {
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `${i.teamName} invites you to join their team: ${i.leagueName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">You are invited to join a team</h2>
       <p>${escapeHtml(i.captainName)}, captain of <strong>${escapeHtml(i.teamName)}</strong>, invites you to join the team in <strong>${escapeHtml(i.leagueName)}</strong>.</p>
       <p>Open the league page, logged in with this email, to accept or decline.</p>`,
      "See the invitation", mlpLeagueUrl(i),
    ),
  });
}

export async function sendMlpInviteAnswerEmail(to: string, i: MlpLeagueRef & { teamName: string; playerFirstName: string; accepted: boolean }): Promise<void> {
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: i.accepted ? `${i.playerFirstName} joined ${i.teamName}` : `${i.playerFirstName} declined your invitation`,
    html: baseTemplate(
      i.accepted
        ? `<h2 style="margin:0 0 12px;font-size:20px">Your invitation was accepted</h2>
           <p>${escapeHtml(i.playerFirstName)} accepted and is now on the roster of <strong>${escapeHtml(i.teamName)}</strong> in <strong>${escapeHtml(i.leagueName)}</strong>.</p>
           <p>The new player is not marked as paid yet. Entry fees are handled directly by the club.</p>`
        : `<h2 style="margin:0 0 12px;font-size:20px">Your invitation was declined</h2>
           <p>${escapeHtml(i.playerFirstName)} declined the invitation to join <strong>${escapeHtml(i.teamName)}</strong> in <strong>${escapeHtml(i.leagueName)}</strong>.</p>`,
      "Open the league", mlpLeagueUrl(i),
    ),
  });
}

export async function sendMlpPlacedEmail(to: string, i: MlpLeagueRef & { teamName: string; isNewTeam: boolean }): Promise<void> {
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `You are on a team: ${i.teamName} (${i.leagueName})`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">You have a team</h2>
       <p>The club placed you on <strong>${escapeHtml(i.teamName)}</strong> in <strong>${escapeHtml(i.leagueName)}</strong>${i.isNewTeam ? ", a new team of which you are the captain for now" : ""}.</p>
       <p>Log in with this email to see your team and your next match. Entry fees are handled directly by the club.</p>`,
      "Open the league", mlpLeagueUrl(i),
    ),
  });
}

// Each teammate gets their own copy, so players never see each other's email address.
export async function sendMlpTeammateEmails(to: string[], i: MlpSignupInfo): Promise<void> {
  for (const email of to) {
    await sendEmail({
      fromName: i.clubName,
      to: email,
      subject: `You are on team ${i.teamName}: ${i.leagueName}`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">You are on a team</h2>
         <p>${escapeHtml(i.captainName)} is the captain of <strong>${escapeHtml(i.teamName)}</strong>, and you are on the roster for <strong>${escapeHtml(i.leagueName)}</strong> at ${escapeHtml(i.clubName)}.</p>
         ${mlpWhenHtml(i)}
         <p style="margin-bottom:0">The roster:</p>
         ${mlpRosterHtml(i.players)}
         <p>To see your team and your next match, log in on the site with this email address. If you have no account yet, create one with this same email.</p>
         <p>Entry fees are handled directly by the club. If you should not be on this team, tell your captain or the club.</p>`,
        "Open the league", `${APP_URL}/mlp/${i.eventId}`,
      ),
    });
  }
}

// A score was entered or changed: the captain(s) who did not enter it are told, with who to contact if it is wrong.
export async function sendMlpScoreEnteredEmail(to: string[], i: {
  eventId: string; leagueName: string; clubName?: string; label: string; date?: string | null;
  teamA: string; teamB: string; enteredBy: string; changed: boolean;
  games: { label: string; a: number; b: number }[]; gamesA: number; gamesB: number; winner: string; adminEmails: string[];
}): Promise<void> {
  const rows = i.games.map((g) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#555">${escapeHtml(g.label)}</td><td style="padding:4px 0"><strong>${g.a} - ${g.b}</strong></td></tr>`).join("");
  const contacts = i.adminEmails.map((e) => `<a href="mailto:${escapeHtml(e)}">${escapeHtml(e)}</a>`).join(", ");
  for (const email of to) {
    await sendEmail({
      fromName: i.clubName,
      to: email,
      subject: `${i.changed ? "Score changed" : "Score entered"}: ${i.teamA} vs ${i.teamB} (${i.leagueName})`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">${i.changed ? "A score was changed" : "A score was entered"}</h2>
         <p>${escapeHtml(i.enteredBy)} ${i.changed ? "changed" : "entered"} the score for <strong>${escapeHtml(i.teamA)} vs ${escapeHtml(i.teamB)}</strong> in ${escapeHtml(i.leagueName)} (${escapeHtml(i.label)}${i.date ? `, ${formatEmailDate(i.date)}` : ""}).</p>
         <p style="margin-bottom:4px">Scores are shown as ${escapeHtml(i.teamA)} - ${escapeHtml(i.teamB)}:</p>
         <table style="border-collapse:collapse;font-size:14px">${rows}</table>
         <p><strong>${escapeHtml(i.winner)}</strong> wins the match ${Math.max(i.gamesA, i.gamesB)} games to ${Math.min(i.gamesA, i.gamesB)}${i.gamesA === i.gamesB ? " and the dreambreaker" : ""}.</p>
         <p>If the score isn't correct, reach out to ${contacts || "your club"}.</p>`,
        "Open the league", `${APP_URL}/mlp/${i.eventId}`,
      ),
    });
  }
}

// A team was removed from a league (or withdrawn mid-season): every player on it gets a confirmation.
export async function sendMlpTeamRemovedEmail(to: string[], i: {
  leagueName: string; clubName?: string; teamName: string; by: "club" | "captain"; captainName: string;
  midSeason: boolean; wasWaiting: boolean; adminEmails: string[];
}): Promise<void> {
  const contacts = i.adminEmails.map((e) => `<a href="mailto:${escapeHtml(e)}">${escapeHtml(e)}</a>`).join(", ");
  const who = i.by === "captain" ? `Your captain, ${escapeHtml(i.captainName)}, withdrew the team.` : "The club removed the team.";
  for (const email of to) {
    await sendEmail({
      fromName: i.clubName,
      to: email,
      subject: `Confirmed: ${i.teamName} is no longer in ${i.leagueName}`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">You were removed from the league</h2>
         <p>This confirms that your team <strong>${escapeHtml(i.teamName)}</strong> is no longer ${i.wasWaiting ? "on the waiting list for" : "in"} <strong>${escapeHtml(i.leagueName)}</strong>${i.clubName ? ` at ${escapeHtml(i.clubName)}` : ""}. ${who}</p>
         ${i.midSeason ? "<p>The results your team already played stay in the standings. Its remaining matches count as forfeits.</p>" : ""}
         <p>Entry fees are handled directly by the club. If you have a question, or think this is a mistake, reach out to ${contacts || "your club"}.</p>`,
      ),
    });
  }
}

// Weekly ladder: a spot opened and this player moved in from the waiting list.
export async function sendWeeklySpotOpenedEmail(to: string, i: { ladderId: string; ladderName: string; clubName?: string }): Promise<void> {
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `A spot opened: you are in ${i.ladderName}`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">A spot opened: you are in</h2>
       <p>A spot opened in <strong>${escapeHtml(i.ladderName)}</strong>${i.clubName ? ` at ${escapeHtml(i.clubName)}` : ""}, and you were first on the waiting list. You now have the spot.</p>
       <p>If you can no longer play, please leave the ladder on its page so the next person can have your spot.</p>`,
      "Open the ladder", `${APP_URL}/weekly/${i.ladderId}`,
    ),
  });
}

// The club sends each player their team's schedule, with where to go.
export async function sendMlpScheduleEmail(to: string[], i: {
  eventId: string; leagueName: string; clubName?: string; teamName: string; startTime?: string | null;
  place: string[]; rows: { label: string; date?: string | null; opponent: string | null }[]; championshipDate?: string | null;
}): Promise<void> {
  const cell = "padding:6px 12px 6px 0;border-bottom:1px solid #eee;font-size:14px";
  const rows = i.rows.map((r) => `<tr><td style="${cell};color:#555">${escapeHtml(r.label)}</td><td style="${cell}">${r.date ? formatEmailDate(r.date) : ""}</td><td style="${cell}">${r.opponent ? `vs <strong>${escapeHtml(r.opponent)}</strong>` : "<span style=\"color:#777\">No match this week</span>"}</td></tr>`).join("");
  const place = i.place.filter(Boolean).map(escapeHtml).join("<br>");
  const map = i.place.filter(Boolean).length > 0 ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(i.place.filter(Boolean).join(", "))}` : null;
  for (const email of to) {
    await sendEmail({
      fromName: i.clubName,
      to: email,
      subject: `Your schedule: ${i.teamName} in ${i.leagueName}`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">The schedule is out</h2>
         <p>Here is the schedule for <strong>${escapeHtml(i.teamName)}</strong> in ${escapeHtml(i.leagueName)}${i.clubName ? ` at ${escapeHtml(i.clubName)}` : ""}.</p>
         ${i.startTime ? `<p><strong>Start time:</strong> ${escapeHtml(i.startTime)}</p>` : ""}
         ${place ? `<p><strong>Where:</strong><br>${place}${map ? `<br><a href="${map}">Open in Google Maps</a>` : ""}</p>` : ""}
         <table style="border-collapse:collapse;margin:8px 0 12px">${rows}${i.championshipDate ? `<tr><td style="${cell};color:#555">Championship day</td><td style="${cell}">${formatEmailDate(i.championshipDate)}</td><td style="${cell}">Opponent decided by the standings</td></tr>` : ""}</table>
         <p>Dates can change. The league page always has the latest schedule, and the scores and standings during the season.</p>`,
        "Open the league", `${APP_URL}/mlp/${i.eventId}`,
      ),
    });
  }
}

type LineupNames = Record<"wd" | "md" | "mx1" | "mx2", string[]>;
const LINEUP_ROWS: [keyof LineupNames, string][] = [["wd", "Women's doubles"], ["md", "Men's doubles"], ["mx1", "Mixed 1"], ["mx2", "Mixed 2"]];

// Both lineups are in: each captain gets both, side by side.
export async function sendMlpLineupsRevealedEmail(to: string[], i: MlpLeagueRef & {
  label: string; date?: string | null; teamA: string; teamB: string; lineupA: LineupNames; lineupB: LineupNames;
}): Promise<void> {
  const cell = "padding:6px 12px 6px 0;vertical-align:top";
  const rows = LINEUP_ROWS.map(([k, label]) =>
    `<tr><td style="${cell};color:#555">${label}</td><td style="${cell}">${i.lineupA[k].map(escapeHtml).join("<br>")}</td><td style="${cell}">${i.lineupB[k].map(escapeHtml).join("<br>")}</td></tr>`).join("");
  for (const email of to) {
    await sendEmail({
      fromName: i.clubName,
      to: email,
      subject: `Lineups are in: ${i.teamA} vs ${i.teamB} (${i.leagueName})`,
      html: baseTemplate(
        `<h2 style="margin:0 0 12px;font-size:20px">Both lineups are in</h2>
         <p>Both captains have sent their lineup for <strong>${escapeHtml(i.teamA)} vs ${escapeHtml(i.teamB)}</strong> in ${escapeHtml(i.leagueName)} (${escapeHtml(i.label)}${i.date ? `, ${formatEmailDate(i.date)}` : ""}). Neither could see the other's before sending.</p>
         <table style="border-collapse:collapse;font-size:14px">
           <tr><td style="${cell}"></td><td style="${cell}"><strong>${escapeHtml(i.teamA)}</strong></td><td style="${cell}"><strong>${escapeHtml(i.teamB)}</strong></td></tr>
           ${rows}
         </table>
         <p>The lineups are now locked. If a player cannot make it, ask a club admin to change yours.</p>`,
        "Open the league", `${APP_URL}/mlp/${i.eventId}`,
      ),
    });
  }
}

// One lineup is in: the other captain is told theirs is still missing (never what the lineup is).
export async function sendMlpLineupWaitingEmail(to: string, i: MlpLeagueRef & { label: string; date?: string | null; myTeam: string; otherTeam: string }): Promise<void> {
  await sendEmail({
    fromName: i.clubName,
    to,
    subject: `Your lineup is needed: ${i.myTeam} vs ${i.otherTeam} (${i.leagueName})`,
    html: baseTemplate(
      `<h2 style="margin:0 0 12px;font-size:20px">Your lineup is needed</h2>
       <p><strong>${escapeHtml(i.otherTeam)}</strong> has sent its lineup for your match in ${escapeHtml(i.leagueName)} (${escapeHtml(i.label)}${i.date ? `, ${formatEmailDate(i.date)}` : ""}).</p>
       <p>It stays hidden until <strong>${escapeHtml(i.myTeam)}</strong> has sent one too. Choose who plays women's doubles, men's doubles and the two mixed games on the league page. Both lineups are shown as soon as yours is in.</p>`,
      "Send my lineup", `${APP_URL}/mlp/${i.eventId}`,
    ),
  });
}


import { localDateKey, localLabel, localTimeLabel, nowIso } from "./time";
import { getDb } from "./db";
import {
  claimDueAppointmentReminders,
  markAppointmentReminderSent,
  type Appointment,
  type AppointmentReminder,
} from "./appointments";
import type { AppointmentShare } from "./appointment-shares";
import {
  claimDueReminders,
  markReminderSent,
  type Reminder,
} from "./reminders";
import { sendTelegramInvite, sendTelegramText } from "./telegram";

export interface ReminderDispatchResult {
  checked: number;
  sent: number;
  failed: number;
}

async function tenantIds(): Promise<string[]> {
  const result = await getDb().execute(`
    SELECT tenant_id FROM tasks
    UNION
    SELECT tenant_id FROM appointments
    UNION
    SELECT tenant_id FROM entries
    ORDER BY tenant_id
  `);
  return result.rows.map((row) => String(row.tenant_id));
}

function reminderMessage(reminder: Reminder): string {
  return `⏰ Lembrete: ${reminder.task_title}\nHorário: ${reminder.remind_local}`;
}

function appointmentReminderMessage(reminder: AppointmentReminder): string {
  const lead = reminder.kind === "24h" ? "24 horas" : "15 minutos";
  return `⏰ Compromisso em ${lead}: ${reminder.title}\nHorário: ${localLabel(reminder.start)}`;
}

export function appointmentShareDateLabel(
  share: Pick<AppointmentShare, "start" | "end">,
): string {
  if (localDateKey(share.start) === localDateKey(share.end)) {
    return `${localLabel(share.start)} até ${localTimeLabel(share.end)}`;
  }

  return `${localLabel(share.start)} até ${localLabel(share.end)}`;
}

function appointmentShareDetails(share: AppointmentShare): string {
  const lines = [
    `📌 ${share.title}`,
    `🗓️ ${appointmentShareDateLabel(share)}`,
  ];

  if (share.location) lines.push(`📍 ${share.location}`);
  if (share.notes) lines.push(`📝 ${share.notes}`);

  return lines.join("\n");
}

export function appointmentShareInviteMessage(share: AppointmentShare): string {
  return [
    `📅 Compromisso compartilhado por ${share.fromName}:`,
    "",
    appointmentShareDetails(share),
    "",
    "Quer incluir na sua agenda?",
  ].join("\n");
}

export async function sendAppointmentShareInvite(
  share: AppointmentShare,
): Promise<void> {
  await sendTelegramInvite(share.toTenantId, appointmentShareInviteMessage(share), [
    [
      { text: "✅ Aceitar", callback_data: `appt_share:accept:${share.id}` },
      { text: "❌ Recusar", callback_data: `appt_share:decline:${share.id}` },
    ],
  ]);
}

export function appointmentShareResultMessage(
  share: AppointmentShare,
  action: "accepted" | "declined",
  conflicts: Appointment[] = [],
): string {
  if (action === "declined") {
    return [
      "❌ Convite recusado.",
      "",
      appointmentShareDetails(share),
      "",
      "Nenhum compromisso foi adicionado à sua agenda.",
    ].join("\n");
  }

  const lines = [
    "✅ Convite aceito!",
    "",
    appointmentShareDetails(share),
    "",
    "O compromisso foi adicionado à sua agenda.",
  ];

  if (conflicts.length > 0) {
    const titles = conflicts
      .slice(0, 3)
      .map((item) => item.title)
      .join(", ");
    lines.push("", `⚠️ Atenção: já existe compromisso nesse horário (${titles}).`);
  }

  return lines.join("\n");
}

export async function notifyAppointmentShareResponse(
  share: AppointmentShare,
  action: "accepted" | "declined",
): Promise<void> {
  const text =
    action === "accepted"
      ? `✅ ${share.toName} aceitou seu convite e adicionou "${share.title}" à agenda.`
      : `❌ ${share.toName} recusou o convite de "${share.title}".`;

  try {
    await sendTelegramText(share.fromTenantId, text);
  } catch (error) {
    console.error(
      `Falha ao avisar ${share.fromTenantId} sobre o convite ${share.id}:`,
      error instanceof Error ? error.message : error,
    );
  }
}

export async function sendDueReminders(): Promise<ReminderDispatchResult> {
  let sent = 0;
  let failed = 0;
  let checked = 0;

  for (const tenantId of await tenantIds()) {
    const reminders = await claimDueReminders(tenantId, nowIso(), 20);
    const appointmentReminders = await claimDueAppointmentReminders(tenantId, nowIso(), 20);
    checked += reminders.length + appointmentReminders.length;

    for (const reminder of reminders) {
      try {
        await sendTelegramText(tenantId, reminderMessage(reminder));
        await markReminderSent(tenantId, reminder.id);
        sent += 1;
      } catch (error) {
        failed += 1;
        console.error(`Falha ao enviar lembrete ${reminder.id}:`, error instanceof Error ? error.message : error);
      }
    }

    for (const reminder of appointmentReminders) {
      try {
        await sendTelegramText(tenantId, appointmentReminderMessage(reminder));
        await markAppointmentReminderSent(tenantId, reminder.id);
        sent += 1;
      } catch (error) {
        failed += 1;
        console.error(`Falha ao enviar lembrete de compromisso ${reminder.id}:`, error instanceof Error ? error.message : error);
      }
    }

    if (reminders.length > 0 || appointmentReminders.length > 0) {
      console.log(`Tenant ${tenantId}: ${reminders.length + appointmentReminders.length} lembretes vencidos.`);
    }
  }

  return { checked, sent, failed };
}

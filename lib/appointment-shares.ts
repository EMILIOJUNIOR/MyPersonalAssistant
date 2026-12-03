import { randomUUID } from "node:crypto";

import {
  cancelAppointment,
  createAppointment,
  findConflictingAppointments,
  getAppointment,
  type Appointment,
} from "./appointments";
import { getDb } from "./db";
import {
  findTenantByUsername,
  findTenantsByUserName,
  getTenantProfile,
  normalizeUsername,
  tenantDisplayName,
  type TenantProfile,
} from "./preferences";
import { nowIso } from "./time";

export type AppointmentShareStatus = "pending" | "accepted" | "declined" | "cancelled";

export interface AppointmentShare {
  id: string;
  appointmentId: string;
  fromTenantId: string;
  toTenantId: string;
  fromName: string;
  toName: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  notes?: string;
  status: AppointmentShareStatus;
  createdAppointmentId?: string;
  createdAt: string;
  respondedAt?: string;
  updatedAt: string;
}

export interface ShareAppointmentInput {
  fromTenantId: string;
  appointmentId: string;
  recipient: string;
}

export interface AcceptedAppointmentShare {
  share: AppointmentShare;
  appointment: Appointment;
  conflicts: Appointment[];
}

function rowToAppointmentShare(row: Record<string, unknown>): AppointmentShare {
  const share: AppointmentShare = {
    id: String(row.id),
    appointmentId: String(row.appointment_id),
    fromTenantId: String(row.from_tenant_id),
    toTenantId: String(row.to_tenant_id),
    fromName: String(row.from_name),
    toName: String(row.to_name),
    title: String(row.title),
    start: String(row.start_at),
    end: String(row.end_at),
    status: row.status as AppointmentShareStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };

  if (row.location !== null && row.location !== undefined) {
    share.location = String(row.location);
  }
  if (row.notes !== null && row.notes !== undefined) {
    share.notes = String(row.notes);
  }
  if (row.created_appointment_id !== null && row.created_appointment_id !== undefined) {
    share.createdAppointmentId = String(row.created_appointment_id);
  }
  if (row.responded_at !== null && row.responded_at !== undefined) {
    share.respondedAt = String(row.responded_at);
  }

  return share;
}

async function getShareForRecipient(
  tenantId: string,
  shareId: string,
): Promise<AppointmentShare | null> {
  const result = await getDb().execute({
    sql: "SELECT * FROM appointment_shares WHERE id = ? AND to_tenant_id = ?",
    args: [shareId, tenantId],
  });
  const row = result.rows[0];
  return row ? rowToAppointmentShare(row as Record<string, unknown>) : null;
}

async function getShareForTenant(
  tenantId: string,
  shareId: string,
): Promise<AppointmentShare | null> {
  const result = await getDb().execute({
    sql: `SELECT * FROM appointment_shares
          WHERE id = ? AND (from_tenant_id = ? OR to_tenant_id = ?)`,
    args: [shareId, tenantId, tenantId],
  });
  const row = result.rows[0];
  return row ? rowToAppointmentShare(row as Record<string, unknown>) : null;
}

async function resolveShareRecipient(identifier: string): Promise<TenantProfile> {
  const cleaned = identifier.trim().replace(/^@+/, "").trim();
  if (!cleaned) {
    throw new Error("Informe o nome ou @username da pessoa que vai receber o compromisso.");
  }

  const byName = await findTenantsByUserName(cleaned);

  if (byName.length === 1) return byName[0];

  if (byName.length > 1) {
    const exactUsername = byName.find(
      (profile) =>
        profile.username !== null &&
        normalizeUsername(profile.username) === normalizeUsername(cleaned),
    );
    if (exactUsername) return exactUsername;

    const publicUsernames = byName
      .map((profile) => profile.username)
      .filter((username): username is string => Boolean(username));

    const hint =
      publicUsernames.length > 0
        ? ` Use o @username público para escolher: ${publicUsernames
            .map((username) => `@${username}`)
            .join(", ")}.`
        : " Peça para a pessoa definir um @username público no Telegram e use @username.";

    throw new Error(`Encontrei mais de uma pessoa chamada "${cleaned}".${hint}`);
  }

  const byUsername = await findTenantByUsername(cleaned);
  if (byUsername) return byUsername;

  throw new Error(
    `Não encontrei "${cleaned}" entre os usuários da LumIA. A pessoa precisa já ter conversado comigo e ter um nome de tratamento salvo; se ela tiver um @username público, você também pode usar @username.`,
  );
}

export async function shareAppointment(
  input: ShareAppointmentInput,
): Promise<AppointmentShare> {
  const appointment = await getAppointment(input.fromTenantId, input.appointmentId);
  if (!appointment) {
    throw new Error("Não encontrei esse compromisso na sua agenda.");
  }
  if (appointment.status !== "confirmed") {
    throw new Error("Esse compromisso está cancelado e não pode ser compartilhado.");
  }
  if (Date.parse(appointment.end) <= Date.now()) {
    throw new Error("Esse compromisso já terminou e não pode ser compartilhado.");
  }

  const recipient = await resolveShareRecipient(input.recipient);
  if (recipient.tenantId === input.fromTenantId) {
    throw new Error("Você não pode compartilhar um compromisso com você mesmo.");
  }

  const duplicated = await getDb().execute({
    sql: `SELECT id FROM appointment_shares
          WHERE appointment_id = ? AND to_tenant_id = ? AND status = 'pending'
          LIMIT 1`,
    args: [appointment.id, recipient.tenantId],
  });
  if (duplicated.rows.length > 0) {
    throw new Error(
      `Você já compartilhou esse compromisso com ${tenantDisplayName(recipient)} e o convite ainda está pendente.`,
    );
  }

  const sender = await getTenantProfile(input.fromTenantId);
  const share: AppointmentShare = {
    id: `share_${randomUUID().slice(0, 8)}`,
    appointmentId: appointment.id,
    fromTenantId: input.fromTenantId,
    toTenantId: recipient.tenantId,
    fromName: tenantDisplayName(sender),
    toName: tenantDisplayName(recipient),
    title: appointment.title,
    start: appointment.start,
    end: appointment.end,
    status: "pending",
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  if (appointment.location) share.location = appointment.location;
  if (appointment.notes) share.notes = appointment.notes;

  await getDb().execute({
    sql: `INSERT INTO appointment_shares
            (id, appointment_id, from_tenant_id, to_tenant_id, from_name, to_name,
             title, start_at, end_at, location, notes, status, created_appointment_id,
             created_at, responded_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, NULL, ?)`,
    args: [
      share.id,
      share.appointmentId,
      share.fromTenantId,
      share.toTenantId,
      share.fromName,
      share.toName,
      share.title,
      share.start,
      share.end,
      share.location ?? null,
      share.notes ?? null,
      share.createdAt,
      share.updatedAt,
    ],
  });

  return share;
}

export async function discardPendingAppointmentShare(
  fromTenantId: string,
  shareId: string,
): Promise<void> {
  await getDb().execute({
    sql: `DELETE FROM appointment_shares
          WHERE id = ? AND from_tenant_id = ? AND status = 'pending'`,
    args: [shareId, fromTenantId],
  });
}

export async function listAppointmentShares(
  tenantId: string,
  direction: "received" | "sent",
  status?: AppointmentShareStatus,
  limit = 20,
): Promise<AppointmentShare[]> {
  const conditions = [direction === "received" ? "to_tenant_id = ?" : "from_tenant_id = ?"];
  const args: (string | number)[] = [tenantId];

  if (status) {
    conditions.push("status = ?");
    args.push(status);
  }

  args.push(Math.min(Math.max(Math.trunc(limit), 1), 50));

  const result = await getDb().execute({
    sql: `SELECT * FROM appointment_shares
          WHERE ${conditions.join(" AND ")}
          ORDER BY created_at DESC
          LIMIT ?`,
    args,
  });

  return result.rows.map((row) => rowToAppointmentShare(row as Record<string, unknown>));
}

export async function acceptAppointmentShare(
  tenantId: string,
  shareId: string,
): Promise<AcceptedAppointmentShare> {
  const share = await getShareForRecipient(tenantId, shareId);
  if (!share) throw new Error("Convite não encontrado.");
  if (share.status === "accepted") throw new Error("Este convite já foi aceito.");
  if (share.status !== "pending") throw new Error("Este convite não está mais pendente.");
  if (Date.parse(share.end) <= Date.now()) {
    throw new Error("Esse compromisso já terminou e não pode mais ser incluído na agenda.");
  }

  const source = await getAppointment(share.fromTenantId, share.appointmentId);
  const sourceChanged =
    !source ||
    source.status !== "confirmed" ||
    source.title !== share.title ||
    source.start !== share.start ||
    source.end !== share.end;

  if (sourceChanged) {
    await getDb().execute({
      sql: `UPDATE appointment_shares
            SET status = 'cancelled', responded_at = ?, updated_at = ?
            WHERE id = ? AND to_tenant_id = ? AND status = 'pending'`,
      args: [nowIso(), nowIso(), shareId, tenantId],
    });
    throw new Error(
      "O compromisso original foi alterado ou cancelado. Peça para a pessoa compartilhar novamente.",
    );
  }

  const conflicts = await findConflictingAppointments(tenantId, share.start, share.end);
  const notes = [share.notes, `Compartilhado por ${share.fromName}`]
    .filter(Boolean)
    .join(" | ");

  const appointment = await createAppointment(
    tenantId,
    {
      title: share.title,
      start: share.start,
      end: share.end,
      location: share.location ?? null,
      notes: notes || null,
    },
    true,
  );

  const claimed = await getDb().execute({
    sql: `UPDATE appointment_shares
          SET status = 'accepted', created_appointment_id = ?, responded_at = ?, updated_at = ?
          WHERE id = ? AND to_tenant_id = ? AND status = 'pending'`,
    args: [appointment.id, nowIso(), nowIso(), shareId, tenantId],
  });

  if (claimed.rowsAffected === 0) {
    await cancelAppointment(tenantId, appointment.id, "Convite já respondido em outra sessão.");
    throw new Error("Este convite já foi respondido.");
  }

  const updated = await getShareForTenant(tenantId, shareId);
  if (!updated) throw new Error("Convite não encontrado após a resposta.");

  return { share: updated, appointment, conflicts };
}

export async function declineAppointmentShare(
  tenantId: string,
  shareId: string,
): Promise<AppointmentShare> {
  const share = await getShareForRecipient(tenantId, shareId);
  if (!share) throw new Error("Convite não encontrado.");
  if (share.status === "declined") throw new Error("Este convite já foi recusado.");
  if (share.status !== "pending") throw new Error("Este convite não está mais pendente.");

  const declined = await getDb().execute({
    sql: `UPDATE appointment_shares
          SET status = 'declined', responded_at = ?, updated_at = ?
          WHERE id = ? AND to_tenant_id = ? AND status = 'pending'`,
    args: [nowIso(), nowIso(), shareId, tenantId],
  });

  if (declined.rowsAffected === 0) {
    throw new Error("Este convite já foi respondido.");
  }

  const updated = await getShareForTenant(tenantId, shareId);
  if (!updated) throw new Error("Convite não encontrado após a resposta.");
  return updated;
}

import { getDb } from "./db";
import { nowIso } from "./time";

const MAX_NAME_LENGTH = 80;

export interface TenantProfile {
  tenantId: string;
  userName: string | null;
  firstName: string | null;
  username: string | null;
}

export interface TelegramProfileInput {
  username?: string | null;
  firstName?: string | null;
}

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@+/, "").toLowerCase();
}

/**
 * Normaliza o nome de tratamento para busca: remove @, espaços duplicados,
 * diferenças de maiúsculas/minúsculas e acentos.
 */
export function normalizePersonName(value: string): string {
  return value
    .trim()
    .replace(/^@+/, "")
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function optionalText(value: string | null | undefined): string | null {
  const result = value?.replace(/\s+/g, " ").trim();
  return result ? result : null;
}

function rowToTenantProfile(row: Record<string, unknown>): TenantProfile {
  return {
    tenantId: String(row.tenant_id),
    userName: row.user_name === null || row.user_name === undefined ? null : String(row.user_name),
    firstName:
      row.telegram_first_name === null || row.telegram_first_name === undefined
        ? null
        : String(row.telegram_first_name),
    username:
      row.telegram_username === null || row.telegram_username === undefined
        ? null
        : String(row.telegram_username),
  };
}

export async function getUserName(tenantId: string): Promise<string | null> {
  const result = await getDb().execute({
    sql: "SELECT user_name FROM tenant_preferences WHERE tenant_id = ?",
    args: [tenantId],
  });
  const value = result.rows[0]?.user_name;
  return typeof value === "string" && value.trim() ? value : null;
}

export async function setUserName(tenantId: string, value: string): Promise<string> {
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw new Error("Diga um nome válido para eu usar.");
  if (name.length > MAX_NAME_LENGTH) {
    throw new Error(`O nome deve ter no máximo ${MAX_NAME_LENGTH} caracteres.`);
  }

  await getDb().execute({
    sql: `INSERT INTO tenant_preferences (tenant_id, user_name, created_at, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (tenant_id) DO UPDATE SET user_name = excluded.user_name, updated_at = excluded.updated_at`,
    args: [tenantId, name, nowIso(), nowIso()],
  });

  return name;
}

export async function recordTelegramProfile(
  tenantId: string,
  profile: TelegramProfileInput,
): Promise<void> {
  const username = profile.username ? normalizeUsername(profile.username) : null;
  const firstName = optionalText(profile.firstName);

  if (!username && !firstName) return;

  await getDb().execute({
    sql: `INSERT INTO tenant_preferences
            (tenant_id, telegram_username, telegram_first_name, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (tenant_id) DO UPDATE SET
            telegram_username = excluded.telegram_username,
            telegram_first_name = excluded.telegram_first_name,
            updated_at = excluded.updated_at`,
    args: [tenantId, username, firstName, nowIso(), nowIso()],
  });
}

export async function getTenantProfile(tenantId: string): Promise<TenantProfile | null> {
  const result = await getDb().execute({
    sql: `SELECT tenant_id, user_name, telegram_first_name, telegram_username
          FROM tenant_preferences
          WHERE tenant_id = ?`,
    args: [tenantId],
  });
  const row = result.rows[0];
  if (!row) return null;

  return rowToTenantProfile(row as Record<string, unknown>);
}

export async function findTenantByUsername(username: string): Promise<TenantProfile | null> {
  const normalized = normalizeUsername(username);
  if (!normalized) return null;

  const result = await getDb().execute({
    sql: `SELECT tenant_id, user_name, telegram_first_name, telegram_username
          FROM tenant_preferences
          WHERE lower(telegram_username) = ?
          LIMIT 1`,
    args: [normalized],
  });
  const row = result.rows[0];
  return row ? rowToTenantProfile(row as Record<string, unknown>) : null;
}

/**
 * Busca tenants pelo nome de tratamento (`user_name`), sem diferenciar
 * maiúsculas nem acentos. Pode retornar mais de um resultado.
 */
export async function findTenantsByUserName(name: string): Promise<TenantProfile[]> {
  const normalized = normalizePersonName(name);
  if (!normalized) return [];

  const result = await getDb().execute({
    sql: `SELECT tenant_id, user_name, telegram_first_name, telegram_username
          FROM tenant_preferences
          WHERE user_name IS NOT NULL`,
  });

  return result.rows
    .map((row) => rowToTenantProfile(row as Record<string, unknown>))
    .filter(
      (profile) =>
        profile.userName !== null && normalizePersonName(profile.userName) === normalized,
    );
}

export function tenantDisplayName(profile: TenantProfile | null): string {
  if (!profile) return "Um usuário da LumIA";
  if (profile.userName) return profile.userName;
  if (profile.firstName) return profile.firstName;
  if (profile.username) return `@${profile.username}`;
  return "Um usuário da LumIA";
}

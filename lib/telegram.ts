const TIMEOUT_MS = 15_000;

export interface TelegramInlineButton {
  text: string;
  callback_data: string;
}

function getBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN;

  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN não configurado.");
  }

  return token;
}

async function callTelegramApi(
  method: string,
  body: Record<string, unknown>,
): Promise<unknown> {
  const response = await fetch(
    `https://api.telegram.org/bot${getBotToken()}/${method}`,
    {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );

  const payload = (await response.json().catch(() => null)) as
    | { ok?: boolean; description?: string; result?: unknown }
    | null;

  if (!response.ok || !payload?.ok) {
    throw new Error(
      `Telegram ${method} falhou: ${
        payload?.description ?? `HTTP ${response.status}`
      }`,
    );
  }

  return payload.result;
}

export async function sendTelegramText(
  chatId: string,
  text: string,
): Promise<void> {
  await callTelegramApi("sendMessage", { chat_id: chatId, text });
}

export async function sendTelegramInvite(
  chatId: string,
  text: string,
  buttons: TelegramInlineButton[][],
): Promise<void> {
  await callTelegramApi("sendMessage", {
    chat_id: chatId,
    text,
    reply_markup: { inline_keyboard: buttons },
  });
}

export async function answerTelegramCallbackQuery(
  callbackQueryId: string,
  text: string,
  showAlert = false,
): Promise<void> {
  await callTelegramApi("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text,
    show_alert: showAlert,
  });
}

export async function editTelegramMessage(
  chatId: string,
  messageId: string,
  text: string,
  buttons: TelegramInlineButton[][] = [],
): Promise<void> {
  await callTelegramApi("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    reply_markup: { inline_keyboard: buttons },
  });
}

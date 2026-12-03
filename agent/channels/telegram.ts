import { defaultTelegramAuth, telegramChannel } from "eve/channels/telegram";

import {
  acceptAppointmentShare,
  declineAppointmentShare,
} from "../../lib/appointment-shares";
import {
  appointmentShareResultMessage,
  notifyAppointmentShareResponse,
} from "../../lib/notifications";
import { recordTelegramProfile } from "../../lib/preferences";
import {
  answerTelegramCallbackQuery,
  editTelegramMessage,
} from "../../lib/telegram";

const SHARE_CALLBACK_PREFIX = "appt_share";

async function safeAnswer(
  callbackQueryId: string,
  text: string,
  showAlert = false,
): Promise<void> {
  try {
    await answerTelegramCallbackQuery(callbackQueryId, text, showAlert);
  } catch (error) {
    console.error(
      "[telegram] falha ao responder callback:",
      error instanceof Error ? error.message : error,
    );
  }
}

async function safeEdit(
  chatId: string,
  messageId: string,
  text: string,
): Promise<void> {
  try {
    await editTelegramMessage(chatId, messageId, text);
  } catch (error) {
    console.error(
      "[telegram] falha ao editar mensagem de convite:",
      error instanceof Error ? error.message : error,
    );
  }
}

export default telegramChannel({
  botUsername: process.env.TELEGRAM_BOT_USERNAME,
  async onMessage(_ctx, message) {
    const senderId = message.from?.id;

    if (message.chat.type !== "private" || senderId === undefined) {
      return null;
    }

    try {
      await recordTelegramProfile(senderId, {
        username: message.from?.username,
        firstName: message.from?.firstName,
      });
    } catch (error) {
      console.error(
        "[telegram] falha ao registrar perfil do tenant:",
        error instanceof Error ? error.message : error,
      );
    }

    return { auth: defaultTelegramAuth(message) };
  },
  async onCallbackQuery(_ctx, query) {
    const data = query.data ?? "";

    if (!data.startsWith(`${SHARE_CALLBACK_PREFIX}:`)) {
      await safeAnswer(query.id, "Ação não reconhecida.");
      return;
    }

    const [, action, shareId] = data.split(":");

    if (!shareId || (action !== "accept" && action !== "decline")) {
      await safeAnswer(query.id, "Convite inválido.", true);
      return;
    }

    try {
      if (action === "accept") {
        const result = await acceptAppointmentShare(query.from.id, shareId);
        await safeAnswer(query.id, "✅ Compromisso adicionado à sua agenda.");
        if (query.message) {
          await safeEdit(
            query.message.chat.id,
            query.message.messageId,
            appointmentShareResultMessage(result.share, "accepted", result.conflicts),
          );
        }
        await notifyAppointmentShareResponse(result.share, "accepted");
        return;
      }

      const share = await declineAppointmentShare(query.from.id, shareId);
      await safeAnswer(query.id, "❌ Convite recusado.");
      if (query.message) {
        await safeEdit(
          query.message.chat.id,
          query.message.messageId,
          appointmentShareResultMessage(share, "declined"),
        );
      }
      await notifyAppointmentShareResponse(share, "declined");
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Não consegui processar o convite.";
      await safeAnswer(query.id, reason, true);
    }
  },
});

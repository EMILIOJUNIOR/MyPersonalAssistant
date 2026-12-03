import { defineTool } from "eve/tools";
import { z } from "zod";

import { discardPendingAppointmentShare, shareAppointment } from "../../lib/appointment-shares";
import { sendAppointmentShareInvite } from "../../lib/notifications";
import { appointmentShareSchema, publicAppointmentShare } from "../lib/appointment-share-schema";
import { tenantId } from "../lib/tenant";

export default defineTool({
  description:
    "Compartilha um compromisso da agenda do usuário com outra pessoa cadastrada na LumIA. Use somente quando o usuário pedir explicitamente. Primeiro encontre o compromisso com list_appointments e passe o id. O destinatário é localizado pelo nome de tratamento salvo (user_name); se não houver, pelo @username público do Telegram. A pessoa precisa já ter conversado com a LumIA. O convite chega com botões Aceitar e Recusar.",
  inputSchema: z.object({
    appointment_id: z.string().min(1).describe("ID do compromisso retornado por list_appointments."),
    recipient: z
      .string()
      .min(1)
      .describe("Nome de tratamento da pessoa, com ou sem @, ou o @username público. Ex.: @MilhoJr."),
  }),
  outputSchema: z.object({ share: appointmentShareSchema }),
  label: {
    start: ({ recipient }) => `Compartilhando com ${recipient}`,
    complete: (_input, output) => `Convite enviado para ${output.share.toName}`,
  },
  async execute({ appointment_id, recipient }, ctx) {
    const ownerTenantId = tenantId(ctx);
    const share = await shareAppointment({
      fromTenantId: ownerTenantId,
      appointmentId: appointment_id,
      recipient,
    });

    try {
      await sendAppointmentShareInvite(share);
    } catch (error) {
      try {
        await discardPendingAppointmentShare(ownerTenantId, share.id);
      } catch (cleanupError) {
        console.error(
          `Falha ao remover convite ${share.id} após erro de envio:`,
          cleanupError instanceof Error ? cleanupError.message : cleanupError,
        );
      }
      const reason = error instanceof Error ? error.message : "erro desconhecido";
      throw new Error(`Não consegui enviar o convite para ${share.toName}: ${reason}`);
    }

    return { share: publicAppointmentShare(share) };
  },
});

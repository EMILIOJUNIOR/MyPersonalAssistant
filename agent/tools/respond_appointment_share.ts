import { defineTool } from "eve/tools";
import { z } from "zod";

import { acceptAppointmentShare, declineAppointmentShare } from "../../lib/appointment-shares";
import { notifyAppointmentShareResponse } from "../../lib/notifications";
import { appointmentSchema } from "../lib/appointment-schema";
import { appointmentShareSchema, publicAppointmentShare } from "../lib/appointment-share-schema";
import { tenantId } from "../lib/tenant";

export default defineTool({
  description:
    "Aceita ou recusa um convite de compromisso compartilhado. Use quando o destinatário responder por texto, por exemplo 'aceito o convite'. Para descobrir o id, use list_appointment_shares com direction=received e status=pending. Ao aceitar, o compromisso é copiado para a agenda do usuário com os lembretes automáticos.",
  inputSchema: z.object({
    share_id: z.string().min(1).describe("ID do convite retornado por list_appointment_shares."),
    action: z.enum(["accept", "decline"]),
  }),
  outputSchema: z.object({
    share: appointmentShareSchema,
    appointment: appointmentSchema.optional(),
    conflicts: z.array(appointmentSchema).default([]),
  }),
  label: {
    start: ({ action }) => (action === "accept" ? "Aceitando convite" : "Recusando convite"),
    complete: (_input, output) => `Convite ${output.share.status}`,
  },
  async execute({ share_id, action }, ctx) {
    const recipientTenantId = tenantId(ctx);

    if (action === "accept") {
      const result = await acceptAppointmentShare(recipientTenantId, share_id);
      await notifyAppointmentShareResponse(result.share, "accepted");
      return {
        share: publicAppointmentShare(result.share),
        appointment: result.appointment,
        conflicts: result.conflicts,
      };
    }

    const share = await declineAppointmentShare(recipientTenantId, share_id);
    await notifyAppointmentShareResponse(share, "declined");
    return { share: publicAppointmentShare(share), conflicts: [] };
  },
});

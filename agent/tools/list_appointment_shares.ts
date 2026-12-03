import { defineTool } from "eve/tools";
import { z } from "zod";

import { listAppointmentShares } from "../../lib/appointment-shares";
import {
  appointmentShareSchema,
  publicAppointmentShare,
} from "../lib/appointment-share-schema";
import { tenantId } from "../lib/tenant";

export default defineTool({
  description:
    "Lista convites de compartilhamento de compromissos recebidos ou enviados. Use quando o usuário perguntar sobre convites pendentes, aceitos, recusados ou quando precisar do id de um convite para responder por texto.",
  inputSchema: z.object({
    direction: z
      .enum(["received", "sent"])
      .default("received")
      .describe("received para convites recebidos; sent para convites enviados."),
    status: z
      .enum(["pending", "accepted", "declined", "cancelled"])
      .optional()
      .describe("Filtra pelo status do convite."),
    limit: z.number().int().min(1).max(50).default(20),
  }),
  outputSchema: z.object({
    direction: z.enum(["received", "sent"]),
    count: z.number().int(),
    shares: z.array(appointmentShareSchema),
  }),
  label: {
    start: ({ direction }) =>
      direction === "received" ? "Consultando convites recebidos" : "Consultando convites enviados",
    complete: (_input, output) => `${output.count} convite(s) encontrado(s)`,
  },
  async execute({ direction, status, limit }, ctx) {
    const shares = await listAppointmentShares(tenantId(ctx), direction, status, limit);
    return {
      direction,
      count: shares.length,
      shares: shares.map(publicAppointmentShare),
    };
  },
});

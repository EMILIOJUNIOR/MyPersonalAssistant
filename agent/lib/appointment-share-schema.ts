import { z } from "zod";

import type { AppointmentShare } from "../../lib/appointment-shares";

export const appointmentShareSchema = z.object({
  id: z.string(),
  title: z.string(),
  start: z.string(),
  end: z.string(),
  location: z.string().optional(),
  notes: z.string().optional(),
  status: z.enum(["pending", "accepted", "declined", "cancelled"]),
  fromName: z.string(),
  toName: z.string(),
  createdAt: z.string(),
  respondedAt: z.string().optional(),
});

export type PublicAppointmentShare = z.infer<typeof appointmentShareSchema>;

export function publicAppointmentShare(share: AppointmentShare): PublicAppointmentShare {
  const result: PublicAppointmentShare = {
    id: share.id,
    title: share.title,
    start: share.start,
    end: share.end,
    status: share.status,
    fromName: share.fromName,
    toName: share.toName,
    createdAt: share.createdAt,
  };

  if (share.location) result.location = share.location;
  if (share.notes) result.notes = share.notes;
  if (share.respondedAt) result.respondedAt = share.respondedAt;

  return result;
}

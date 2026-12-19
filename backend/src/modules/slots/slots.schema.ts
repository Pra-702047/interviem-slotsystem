import { z } from "zod";

export const createSlotSchema = z
  .object({
    interviewerName: z.string().trim().min(2, "Interviewer name is required").max(100),
    interviewerEmail: z
      .string()
      .trim()
      .email("Valid interviewer email is required")
      .transform((v) => v.toLowerCase()),
    title: z.string().trim().min(2).max(120).default("Technical Interview"),
    startTime: z.coerce.date(),
    endTime: z.coerce.date(),
  })
  .refine((data) => data.endTime.getTime() > data.startTime.getTime(), {
    message: "endTime must be strictly after startTime",
    path: ["endTime"],
  });

export const slotIdParamsSchema = z.object({
  id: z.string().uuid("Invalid slot ID format"),
});

export const listSlotsQuerySchema = z.object({
  includeAll: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export type CreateSlotInput = z.infer<typeof createSlotSchema>;

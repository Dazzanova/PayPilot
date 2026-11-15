import { LeaveStatus, LeaveType } from '@prisma/client';
import { z } from 'zod';
import { isDateOnly } from '../../lib/dateOnly';

const dateString = z.string().refine(isDateOnly, 'Expected a real YYYY-MM-DD date');
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const leaveListQuerySchema = paginationSchema.extend({
  status: z.nativeEnum(LeaveStatus).optional(),
  leaveType: z.nativeEnum(LeaveType).optional(),
  employeeId: z.string().uuid().optional(),
  awaiting: z.literal('me').optional(),
});

export const leaveCreateSchema = z
  .object({
    leaveType: z.nativeEnum(LeaveType),
    startDate: dateString,
    endDate: dateString,
    reason: z.string().trim().min(3).max(1000),
  })
  .superRefine((value, ctx) => {
    if (value.endDate < value.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endDate'],
        message: 'End date must be on or after start date',
      });
    }
  });

export const leaveDecisionSchema = z
  .object({
    action: z.enum(['approve', 'reject']),
    comment: z.string().trim().max(1000).optional(),
  })
  .strict();

// Deprecated alias retained until the review route is replaced in Task 8.
export const leaveReviewSchema = leaveDecisionSchema;

export const holidayCreateSchema = z
  .object({
    date: dateString,
    name: z.string().trim().min(1).max(120),
  })
  .strict();

export const holidayUpdateSchema = z
  .object({
    date: dateString.optional(),
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict()
  .refine(
    (value) => value.date !== undefined || value.name !== undefined,
    'At least one field is required'
  );

export const holidayListQuerySchema = z.object({
  year: z.coerce.number().int().min(1900).max(2200).optional(),
});

export type LeaveListQuery = z.infer<typeof leaveListQuerySchema>;
export type LeaveCreateInput = z.infer<typeof leaveCreateSchema>;
export type LeaveDecisionInput = z.infer<typeof leaveDecisionSchema>;
export type LeaveReviewInput = LeaveDecisionInput;
export type HolidayCreateInput = z.infer<typeof holidayCreateSchema>;
export type HolidayUpdateInput = z.infer<typeof holidayUpdateSchema>;
export type HolidayListQuery = z.infer<typeof holidayListQuerySchema>;

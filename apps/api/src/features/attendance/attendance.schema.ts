import { AttendanceStatus } from '@prisma/client';
import { z } from 'zod';
import { isDateOnly } from '../../lib/dateOnly';

const dateString = z.string().refine(isDateOnly, 'Expected a real YYYY-MM-DD date');
const latitudeSchema = z.number().min(-90).max(90);
const longitudeSchema = z.number().min(-180).max(180);
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

function dayCount(from: string, to: string): number {
  return (
    (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) /
      86_400_000 +
    1
  );
}

const rangeRefinement = (
  value: { from?: string; to?: string },
  ctx: z.RefinementCtx
) => {
  if (value.from && value.to) {
    if (value.to < value.from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'End date must be on or after start date',
      });
      return;
    }
    if (dayCount(value.from, value.to) > 92) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Date range must be 92 days or fewer',
      });
    }
  }
};

export const attendanceListQuerySchema = paginationSchema
  .extend({
    workDate: dateString.optional(),
    from: dateString.optional(),
    to: dateString.optional(),
    employeeId: z.string().uuid().optional(),
    status: z.nativeEnum(AttendanceStatus).optional(),
    flaggedOnly: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .superRefine(rangeRefinement);

export const attendancePunchSchema = z.object({
  action: z.enum(['in', 'out']),
  workDate: dateString.optional(),
  notes: z.string().trim().max(500).optional().nullable(),
  location: z
    .object({
      latitude: latitudeSchema,
      longitude: longitudeSchema,
      accuracyMeters: z.number().min(0).max(100_000).optional().nullable(),
    })
    .optional()
    .nullable(),
  device: z
    .object({
      id: z
        .string()
        .regex(/^[A-Za-z0-9._:-]{8,128}$/, 'Device id must be 8-128 URL-safe characters'),
      label: z.string().trim().max(120).optional().nullable(),
    })
    .optional()
    .nullable(),
});

export const attendanceUpsertSchema = z
  .object({
    employeeId: z.string().uuid(),
    workDate: dateString,
    status: z.nativeEnum(AttendanceStatus),
    checkInTime: z.string().datetime().optional().nullable(),
    checkOutTime: z.string().datetime().optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .superRefine((value, ctx) => {
    if (value.checkInTime && value.checkOutTime && new Date(value.checkOutTime) <= new Date(value.checkInTime)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['checkOutTime'], message: 'Check-out time must be after check-in time' });
    }
  });

export const attendanceOfficeCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  radiusMeters: z.number().int().min(25).max(5_000).default(150),
});

export const attendanceOfficeUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    latitude: latitudeSchema.optional(),
    longitude: longitudeSchema.optional(),
    radiusMeters: z.number().int().min(25).max(5_000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const attendanceSettingsUpdateSchema = z
  .object({ geofenceEnabled: z.boolean() })
  .strict();

export const attendanceOfficeAssignmentSchema = z
  .object({ officeLocationId: z.string().uuid().nullable() })
  .strict();

export const attendanceOfficeIdSchema = z.string().uuid();

export const attendanceTimesheetQuerySchema = z
  .object({
    from: dateString,
    to: dateString,
    employeeId: z.string().uuid().optional(),
    status: z.nativeEnum(AttendanceStatus).optional(),
  })
  .superRefine(rangeRefinement);

export type AttendanceListQuery = z.infer<typeof attendanceListQuerySchema>;
export type AttendancePunchInput = z.infer<typeof attendancePunchSchema>;
export type AttendanceUpsertInput = z.infer<typeof attendanceUpsertSchema>;
export type AttendanceOfficeCreateInput = z.infer<typeof attendanceOfficeCreateSchema>;
export type AttendanceOfficeUpdateInput = z.infer<typeof attendanceOfficeUpdateSchema>;
export type AttendanceSettingsUpdateInput = z.infer<typeof attendanceSettingsUpdateSchema>;
export type AttendanceTimesheetQuery = z.infer<typeof attendanceTimesheetQuerySchema>;

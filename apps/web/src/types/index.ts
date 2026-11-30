export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'HR_MANAGER' | 'MANAGER' | 'EMPLOYEE';

export interface CurrentUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl?: string;
  organization: {
    id: string;
    name: string;
    plan: string;
  };
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string;
  headOfDepartment: string;
  employeeCount: number;
  allocatedBudget: number;
}

export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACTOR' | 'INTERN';
export type EmployeeStatus = 'ACTIVE' | 'ON_LEAVE' | 'SUSPENDED' | 'TERMINATED';

export interface Employee {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  jobTitle: string;
  departmentId: string;
  departmentName: string;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  joinedAt: string;
  baseSalary: number;
  avatarUrl?: string;
}

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'ON_LEAVE' | 'REMOTE';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string;
  workDate: string;
  status: AttendanceStatus;
  checkInTime: string | null;
  checkOutTime: string | null;
  workDurationHours?: number;
}

export type LeaveType = 'ANNUAL' | 'SICK' | 'CASUAL' | 'MATERNITY' | 'PATERNITY' | 'UNPAID' | 'BEREAVEMENT';
export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: LeaveStatus;
  reviewedBy?: string;
  createdAt: string;
}

export type PayrollStatus = 'DRAFT' | 'CALCULATING' | 'CALCULATED' | 'APPROVED' | 'PAID' | 'VOID';

export interface PayrollRun {
  id: string;
  periodName: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  status: PayrollStatus;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  employeeCount: number;
}

export interface PayslipLineItemDto {
  id: string;
  kind: 'EARNING' | 'DEDUCTION';
  label: string;
  amount: string;
  ruleId: string | null;
  sortOrder: number;
  calculationEvidence?: unknown | null;
}

export interface PayslipDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  baseSalary: string;
  workingDays: string;
  paidDays: string;
  unpaidDays: string;
  absentDays: string;
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  currency: string;
  status: 'DRAFT' | 'ISSUED' | 'PAID';
  lines: PayslipLineItemDto[];
  calculationEvidence?: {
    calculationId: string | null;
    calculatedAt: string | null;
    engineVersion: string | null;
    configuration: unknown;
    employeeInputs: unknown;
  } | null;
}

export interface PayrollRunSummaryDto {
  id: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  status: PayrollStatus;
  totalGross: string;
  totalDeductions: string;
  totalNet: string;
  payslipCount: number;
  createdAt: string;
  calculatedAt: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  calculationId?: string | null;
  calculationEvidence?: unknown;
}

export interface PayrollRunDto extends PayrollRunSummaryDto {
  payslips: PayslipDto[];
}

export interface DeductionRuleDto {
  id: string;
  name: string;
  type: 'RATE' | 'FIXED';
  value: string;
  taxable: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PayrollTaxSlabDto {
  lower: string;
  upper: string | null;
  rate: number;
}

export interface PayrollTaxSlabsDto {
  effectiveFrom: string;
  slabs: PayrollTaxSlabDto[];
}

export interface TaxSlabSetInput {
  effectiveFrom: string;
  slabs: PayrollTaxSlabDto[];
}

export interface PayrollStatutorySettingsDto {
  effectiveFrom: string;
  standardDeduction: string;
  rebateThreshold: string;
  rebateMax: string;
  cessRate: number;
  pfEmployeeRate: number;
  pfWageCeiling: string;
  esiEmployeeRate: number;
  esiGrossCeiling: string;
}

export type StatutorySettingsInput = PayrollStatutorySettingsDto;

export interface PayrollProfessionalTaxSlabDto {
  lower: string;
  upper: string | null;
  amount: string;
  februaryAmount: string | null;
}

export interface PayrollProfessionalTaxDto {
  state: string;
  effectiveFrom: string;
  slabs: PayrollProfessionalTaxSlabDto[];
}

export interface ProfessionalTaxInput {
  state: string;
  effectiveFrom: string;
  slabs: PayrollProfessionalTaxSlabDto[];
}

export interface PayrollRunsResult {
  runs: PayrollRunSummaryDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface EmployeeDto {
  id: string;
  employeeNumber: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  employmentType: EmploymentType;
  status: EmployeeStatus;
  joinedAt: string;
  baseSalary: string;
  state: string | null;
  pfApplicable: boolean;
  esiApplicable: boolean;
  departmentId: string | null;
  departmentName: string | null;
  officeLocationId: string | null;
  userId: string | null;
  accountEmail: string | null;
  accountRole: UserRole | null;
  accountActive: boolean | null;
  managerId: string | null;
  managerName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentDto {
  id: string;
  name: string;
  code: string;
  description: string | null;
}

export interface EmployeeListResult {
  employees: EmployeeDto[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  summary: {
    total: number;
    active: number;
    onLeave: number;
    suspended: number;
    terminated: number;
  };
  sort: { field: string; order: string };
}

export interface EmployeeCreateInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  jobTitle: string;
  departmentId?: string | null;
  managerId?: string | null;
  employmentType: EmploymentType;
  joinedAt: string;
  baseSalary: string;
  state?: string | null;
  pfApplicable?: boolean;
  esiApplicable?: boolean;
}

export type EmployeeUpdateInput = Partial<EmployeeCreateInput>;

export interface EmployeeInviteInput {
  role: 'EMPLOYEE' | 'MANAGER';
}

export interface EmployeeInviteResult {
  employee: EmployeeDto;
  account: {
    userId: string;
    email: string;
    role: UserRole;
    temporaryPassword: string | null;
  };
}

export interface EmployeeFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  departmentId?: string;
  status?: EmployeeStatus;
  sort?: 'lastName' | 'joinedAt' | 'employeeNumber' | 'createdAt';
  order?: 'asc' | 'desc';
}

export interface ActivityItem {
  id: string;
  actorName: string;
  action: string;
  target: string;
  timestamp: string;
  type: 'leave' | 'payroll' | 'employee' | 'attendance' | 'department';
}

export interface UpcomingBirthdayOrJoiner {
  id: string;
  employeeName: string;
  jobTitle: string;
  departmentName: string;
  type: 'birthday' | 'anniversary' | 'new_joiner';
  dateString: string;
  relativeBadge: string;
}

export type PayrollImportStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';
export type ValidationSeverity = 'ERROR' | 'WARNING' | 'INFO';

export interface PayrollImportBatch {
  id: string;
  originalFilename: string;
  status: PayrollImportStatus;
  rulesetVersion: string;
  rowCount: number;
  validRowCount: number;
  invalidRowCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  currency: string | null;
  payPeriodStart: string | null;
  payPeriodEnd: string | null;
  fileSizeBytes: number;
  retentionUntil: string;
  filePurgedAt: string | null;
  createdAt: string;
  completedAt: string | null;
  createdBy: { id: string; email: string } | null;
}

export interface PayrollImportRecord {
  id: string;
  rowNumber: number;
  employeeId: string | null;
  employeeNumber: string;
  employeeName: string | null;
  payPeriodStart: string | null;
  payPeriodEnd: string | null;
  currency: string | null;
  grossPay: string | null;
  totalDeductions: string | null;
  netPay: string | null;
  isValid: boolean;
}

export type PayrollReconciliationStatus = 'MATCHED' | 'MISMATCH' | 'MISSING_IMPORT' | 'MISSING_CALCULATION' | 'NOT_COMPARABLE';
export type PayrollReconciliationReviewStatus = 'NOT_REQUIRED' | 'OPEN' | 'RESOLVED' | 'ACCEPTED_EXCEPTION';

export interface PayrollReconciliationItem {
  id: string;
  employeeId: string | null;
  employeeNumber: string | null;
  employeeName: string | null;
  importedRecordId: string | null;
  payslipId: string | null;
  rowNumber: number | null;
  status: PayrollReconciliationStatus;
  reasonCode: string | null;
  findings: string[];
  calculatedGross: string | null;
  importedGross: string | null;
  grossVariance: string | null;
  calculatedDeductions: string | null;
  importedDeductions: string | null;
  deductionsVariance: string | null;
  calculatedNet: string | null;
  importedNet: string | null;
  netVariance: string | null;
  calculationEvidence: unknown;
  reviewStatus: PayrollReconciliationReviewStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  reviewedBy: { id: string; email: string } | null;
}

export interface PayrollReconciliation {
  id: string;
  payrollRunId: string;
  importBatchId: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  calculationId: string | null;
  calculatedAt: string;
  calculationVersion: string;
  algorithmVersion: string;
  totalEmployeesCompared: number;
  exactMatchCount: number;
  mismatchCount: number;
  missingImportCount: number;
  missingCalculationCount: number;
  notComparableCount: number;
  grossVariance: string;
  deductionsVariance: string;
  netVariance: string;
  createdAt: string;
  isOutdated: boolean;
  items?: PayrollReconciliationItem[];
  payrollRun?: { calculationId: string | null; calculatedAt: string | null; status: PayrollStatus };
}

export interface PayrollReconciliationItemsResult {
  items: PayrollReconciliationItem[];
  pagination: Pagination;
}

export interface PayrollImportFinding {
  id: string;
  rowNumber: number | null;
  field: string | null;
  ruleCode: string;
  severity: ValidationSeverity;
  message: string;
  expected: string | null;
  actual: string | null;
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PayrollImportsResult {
  batches: PayrollImportBatch[];
  pagination: Pagination;
}

export interface PayrollImportRecordsResult {
  records: PayrollImportRecord[];
  pagination: Pagination;
}

export interface PayrollImportFindingsResult {
  findings: PayrollImportFinding[];
  pagination: Pagination;
}

export type GeofenceStatus = 'NOT_APPLICABLE' | 'INSIDE' | 'OUTSIDE';

export interface AttendanceRecordDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  workDate: string;
  status: AttendanceStatus;
  checkInTime: string | null;
  checkOutTime: string | null;
  notes: string | null;
  officeName: string | null;
  geofenceStatus: GeofenceStatus;
  checkOutGeofenceStatus: GeofenceStatus;
  isNewDevice: boolean;
  deviceLabel: string | null;
}

export interface OfficeLocationDto {
  id: string;
  name: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
  isActive: boolean;
  assignedEmployees: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSettingsDto {
  geofenceEnabled: boolean;
  timezone: string;
}

export interface PunchLocationInput {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
}

export interface PunchDeviceInput {
  id: string;
  label?: string | null;
}

export interface AttendanceListResult {
  records: AttendanceRecordDto[];
  pagination: Pagination;
  summary: { present: number; remote: number; halfDay: number; onLeave: number; absent: number };
}

export type LeaveApprovalTier = 'MANAGER' | 'HR';
export type LeaveApprovalStepStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED';

export interface LeaveApprovalStep {
  tier: LeaveApprovalTier;
  sequence: number;
  status: LeaveApprovalStepStatus;
  approverEmail: string | null;
  comment: string | null;
  decidedAt: string | null;
}

export interface LeaveRequestDto {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeNumber: string;
  departmentName: string | null;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  totalDays: string;
  reason: string;
  status: LeaveStatus;
  currentStage: LeaveApprovalTier | null;
  canDecide: boolean;
  approvals: LeaveApprovalStep[];
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  cancelledByEmail: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface LeaveListResult {
  requests: LeaveRequestDto[];
  pagination: Pagination;
  summary: { pending: number; approved: number; rejected: number; cancelled: number };
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardDto {
  scope: 'ORGANIZATION' | 'TEAM' | 'SELF';
  today: string;
  headcount: {
    total: number;
    active: number;
    onLeave: number;
    suspended: number;
    terminated: number;
  } | null;
  attendance: {
    totalEmployees: number;
    recorded: number;
    present: number;
    remote: number;
    halfDay: number;
    onLeave: number;
    absent: number;
    attendanceRate: number;
  };
  leave: {
    pending: number;
    approved: number;
    rejected: number;
    cancelled: number;
    awaitingMe: number;
    recent: LeaveRequestDto[];
  };
  payroll: { latestRun: PayrollRunSummaryDto | null } | null;
  me: {
    employeeId: string;
    employeeName: string;
    employeeNumber: string;
    attendanceToday: {
      status: AttendanceStatus;
      checkInTime: string | null;
      checkOutTime: string | null;
    } | null;
    pendingLeave: number;
    latestPayslip: PayslipDto | null;
  } | null;
  upcomingHolidays: Array<{ id: string; date: string; name: string }>;
}

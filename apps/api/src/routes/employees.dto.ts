import { EmployeeStatus, EmploymentType, Prisma, UserRole } from '@prisma/client';

export type EmployeeWithRelations = Prisma.EmployeeGetPayload<{
  include: {
    department: true;
    manager: { select: { firstName: true; lastName: true; employeeNumber: true } };
    user: {
      select: {
        id: true;
        email: true;
        role: true;
        isActive: true;
        identitySubject: true;
      };
    };
  };
}>;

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
  managerId: string | null;
  managerName: string | null;
  officeLocationId: string | null;
  userId: string | null;
  accountEmail: string | null;
  accountRole: UserRole | null;
  accountActive: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export function toEmployeeDto(employee: EmployeeWithRelations): EmployeeDto {
  return {
    id: employee.id,
    employeeNumber: employee.employeeNumber,
    firstName: employee.firstName,
    lastName: employee.lastName,
    email: employee.email,
    phone: employee.phone,
    jobTitle: employee.jobTitle,
    employmentType: employee.employmentType,
    status: employee.status,
    joinedAt: employee.joinedAt.toISOString().slice(0, 10),
    baseSalary: employee.baseSalary.toFixed(2),
    state: employee.state,
    pfApplicable: employee.pfApplicable,
    esiApplicable: employee.esiApplicable,
    departmentId: employee.departmentId,
    departmentName: employee.department?.name ?? null,
    managerId: employee.managerId,
    managerName: employee.manager
      ? `${employee.manager.firstName} ${employee.manager.lastName}`
      : null,
    officeLocationId: employee.officeLocationId,
    userId: employee.userId,
    accountEmail: employee.user?.email ?? null,
    accountRole: employee.user?.role ?? null,
    accountActive: employee.user?.isActive ?? null,
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
  };
}

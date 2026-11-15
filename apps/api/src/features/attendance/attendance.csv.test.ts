import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTimesheetCsv, hoursBetween } from './attendance.csv';

test('buildTimesheetCsv writes headers and rows with CRLF', () => {
  const csv = buildTimesheetCsv([
    {
      employeeNumber: 'EMP-1',
      employeeName: 'Alice Test',
      departmentName: 'Engineering',
      workDate: '2026-11-14',
      status: 'PRESENT',
      checkIn: '2026-11-14 09:00',
      checkOut: '2026-11-14 17:30',
      hoursWorked: '8.50',
      officeName: 'Mumbai HQ',
      geofenceStatus: 'INSIDE',
      newDevice: false,
      deviceLabel: 'Linux · Desktop',
      notes: 'On site',
    },
  ]);

  const lines = csv.trimEnd().split('\r\n');
  assert.equal(
    lines[0],
    '"employee_number","employee_name","department","work_date","status","check_in","check_out","hours_worked","office","geofence_status","new_device","device_label","notes"'
  );
  assert.ok(lines[1].startsWith('"EMP-1","Alice Test","Engineering","2026-11-14","PRESENT"'));
  assert.ok(lines[1].includes('"8.50"'));
  assert.ok(lines[1].endsWith('"On site"'));
});

test('buildTimesheetCsv leaves missing times and hours blank', () => {
  const csv = buildTimesheetCsv([
    {
      employeeNumber: 'EMP-2',
      employeeName: 'Bob Test',
      departmentName: null,
      workDate: '2026-11-14',
      status: 'ABSENT',
      checkIn: null,
      checkOut: null,
      hoursWorked: null,
      officeName: null,
      geofenceStatus: 'NOT_APPLICABLE',
      newDevice: false,
      deviceLabel: null,
      notes: null,
    },
  ]);
  assert.ok(csv.includes('"","",""'));
});

test('buildTimesheetCsv neutralizes spreadsheet formulas', () => {
  const csv = buildTimesheetCsv([
    {
      employeeNumber: 'EMP-3',
      employeeName: '=SUM(A1)',
      departmentName: null,
      workDate: '2026-11-14',
      status: 'PRESENT',
      checkIn: null,
      checkOut: null,
      hoursWorked: null,
      officeName: null,
      geofenceStatus: 'NOT_APPLICABLE',
      newDevice: true,
      deviceLabel: null,
      notes: null,
    },
  ]);
  assert.ok(csv.includes('"\'=SUM(A1)"'));
});

test('hoursBetween rounds to two decimals and returns null for incomplete pairs', () => {
  assert.equal(hoursBetween(null, null), null);
  assert.equal(hoursBetween(new Date('2026-11-14T09:00:00Z'), null), null);
  assert.equal(
    hoursBetween(new Date('2026-11-14T09:00:00Z'), new Date('2026-11-14T17:30:00Z')),
    '8.50'
  );
});

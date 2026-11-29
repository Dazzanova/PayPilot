import React, { useState } from 'react';
import { Check, Copy, KeyRound, Loader2, UserPlus } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { ApiError } from '../../lib/api';
import { inviteEmployee } from '../../lib/employees';
import type { EmployeeDto, EmployeeInviteResult } from '../../types';

interface InviteAccountDialogProps {
  employee: EmployeeDto | null;
  onClose: () => void;
  onInvited: () => void;
}

export const InviteAccountDialog: React.FC<InviteAccountDialogProps> = ({
  employee,
  onClose,
  onInvited,
}) => {
  const [role, setRole] = useState<'EMPLOYEE' | 'MANAGER'>('EMPLOYEE');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EmployeeInviteResult | null>(null);
  const [copied, setCopied] = useState(false);

  if (!employee) {
    return null;
  }

  const close = () => {
    if (result) {
      onInvited();
    }
    onClose();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const invited = await inviteEmployee(employee.id, { role });
      setResult(invited);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Could not invite this employee. Please try again.'
      );
    } finally {
      setSaving(false);
    }
  };

  const copyPassword = async () => {
    if (!result) {
      return;
    }
    try {
      if (!result.account.temporaryPassword) {
        return;
      }
      await navigator.clipboard.writeText(result.account.temporaryPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal
      open={Boolean(employee)}
      title={
        result
          ? result.account.temporaryPassword
            ? 'Account created'
            : 'Account linked'
          : 'Invite employee'
      }
      description={
        result
          ? result.account.temporaryPassword
            ? `Share these credentials with ${employee.firstName} ${employee.lastName}.`
            : `The existing sign-in for ${employee.firstName} ${employee.lastName} is now linked.`
          : `Create a PayPilot sign-in for ${employee.firstName} ${employee.lastName} (${employee.email}).`
      }
      onClose={saving ? () => undefined : close}
      footer={
        result ? (
          <Button variant="primary" size="sm" onClick={close}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="outline" size="sm" onClick={close} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="invite-account-form"
              disabled={saving}
              icon={
                saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )
              }
            >
              {saving ? 'Creating account…' : 'Send invite'}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-4">
          {result.account.temporaryPassword ? (
            <>
              <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-800">
                <KeyRound className="w-4 h-4 mt-0.5 shrink-0" />
                <p>
                  This password is shown once. The employee must change it after the
                  first sign-in.
                </p>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-600 mb-1.5">
                  Temporary password
                </span>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg font-mono break-all">
                    {result.account.temporaryPassword}
                  </code>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void copyPassword()}
                    icon={
                      copied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )
                    }
                  >
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-xs text-slate-700">
              This employee is linked to an existing sign-in account. Their password
              was not changed.
            </p>
          )}

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <dt className="text-slate-500">Email</dt>
              <dd className="font-medium text-slate-900 mt-0.5">
                {result.account.email}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Role</dt>
              <dd className="font-medium text-slate-900 mt-0.5">
                {result.account.role.replace(/_/g, ' ')}
              </dd>
            </div>
          </dl>
        </div>
      ) : (
        <form id="invite-account-form" onSubmit={submit} className="space-y-4">
          <div>
            <label
              className="block text-xs font-medium text-slate-600 mb-1.5"
              htmlFor="invite-role"
            >
              Account role
            </label>
            <select
              id="invite-role"
              value={role}
              onChange={(event) =>
                setRole(event.target.value as 'EMPLOYEE' | 'MANAGER')
              }
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500"
            >
              <option value="EMPLOYEE">Employee</option>
              <option value="MANAGER">Manager (approves leave)</option>
            </select>
            <p className="text-[11px] text-slate-500 mt-1.5">
              Choose Manager only if this person approves their team's leave.
            </p>
          </div>

          {error && (
            <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  );
};

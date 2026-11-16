import React, { useEffect, useState } from 'react';
import { CheckCircle, Loader2, XCircle } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { ApiError } from '../../lib/api';
import { cancelLeaveRequest, decideLeaveRequest } from '../../lib/leave';
import { formatDate } from '../../lib/utils';
import type { LeaveApprovalStep, LeaveRequestDto } from '../../types';

interface LeaveDetailModalProps {
  request: LeaveRequestDto | null;
  onClose: () => void;
  onChanged: () => void;
}

function stepVariant(status: LeaveApprovalStep['status']) {
  if (status === 'APPROVED') return 'success' as const;
  if (status === 'REJECTED') return 'danger' as const;
  if (status === 'PENDING') return 'warning' as const;
  return 'neutral' as const;
}

export const LeaveDetailModal: React.FC<LeaveDetailModalProps> = ({
  request,
  onClose,
  onChanged,
}) => {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setComment('');
    setError(null);
  }, [request?.id]);

  if (!request) return null;

  const decide = async (action: 'approve' | 'reject') => {
    setBusy(action);
    setError(null);
    try {
      await decideLeaveRequest(request.id, action, comment.trim() || undefined);
      setComment('');
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Decision failed.');
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy('cancel');
    setError(null);
    try {
      await cancelLeaveRequest(request.id);
      onChanged();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Cancellation failed.');
    } finally {
      setBusy(null);
    }
  };

  const canCancel = request.status === 'PENDING' || request.status === 'APPROVED';

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title={`${request.employeeName} · ${request.leaveType}`}
      description={`${formatDate(request.startDate)} – ${formatDate(request.endDate)} · ${request.totalDays} working days`}
      footer={
        canCancel ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void cancel()}
            disabled={!!busy}
          >
            {busy === 'cancel' ? 'Cancelling…' : 'Cancel request'}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {error && (
          <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
            {error}
          </div>
        )}

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Reason
          </p>
          <p className="text-sm text-slate-700 mt-1">{request.reason}</p>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Approval timeline
          </p>
          {request.approvals.length === 0 ? (
            <p className="text-xs text-slate-500 mt-2">No approval history recorded.</p>
          ) : (
            <ol className="mt-2 space-y-2">
              {request.approvals.map((step) => (
                <li
                  key={step.sequence}
                  className="rounded-lg border border-slate-200 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      {step.tier === 'MANAGER' ? 'Manager' : 'HR'}
                    </span>
                    <Badge variant={stepVariant(step.status)} size="sm">
                      {step.status}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {step.approverEmail ?? 'Unassigned HR queue'}
                  </p>
                  {step.comment && (
                    <p className="text-xs text-slate-600 mt-1">{step.comment}</p>
                  )}
                  {step.decidedAt && (
                    <p className="text-[10px] text-slate-400 mt-1">
                      {formatDate(step.decidedAt)}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>

        {request.status === 'PENDING' && request.canDecide && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <label
              className="block text-xs font-medium text-slate-700"
              htmlFor="leave-comment"
            >
              Comment (optional)
            </label>
            <textarea
              id="leave-comment"
              value={comment}
              maxLength={1000}
              rows={2}
              onChange={(event) => setComment(event.target.value)}
              className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => void decide('approve')}
                disabled={!!busy}
                icon={
                  busy === 'approve' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle className="w-4 h-4" />
                  )
                }
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void decide('reject')}
                disabled={!!busy}
                icon={
                  busy === 'reject' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )
                }
              >
                Reject
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

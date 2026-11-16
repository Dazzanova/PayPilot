import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { ApiError } from '../../lib/api';
import {
  createHoliday,
  deleteHoliday,
  listHolidays,
  updateHoliday,
} from '../../lib/leave';
import { formatDate } from '../../lib/utils';
import type { Holiday } from '../../types';

interface HolidaysPanelProps {
  open: boolean;
  onClose: () => void;
}

interface HolidayFormState {
  id: string | null;
  date: string;
  name: string;
}

const EMPTY_FORM: HolidayFormState = { id: null, date: '', name: '' };

export const HolidaysPanel: React.FC<HolidaysPanelProps> = ({ open, onClose }) => {
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [form, setForm] = useState<HolidayFormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (selected: number) => {
    setLoading(true);
    setError(null);
    try {
      const result = await listHolidays(selected);
      setHolidays(result.holidays);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load holidays.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setForm(EMPTY_FORM);
      setError(null);
      void load(year);
    }
  }, [open, year, load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (form.id) {
        await updateHoliday(form.id, { date: form.date, name: form.name.trim() });
      } else {
        await createHoliday({ date: form.date, name: form.name.trim() });
      }
      setForm(EMPTY_FORM);
      await load(year);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save the holiday.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (holiday: Holiday) => {
    setSaving(true);
    setError(null);
    try {
      await deleteHoliday(holiday.id);
      await load(year);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not delete the holiday.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title="Holiday calendar"
      description="Holidays are excluded from leave day counts and payroll proration."
    >
      <div className="space-y-4">
        {error && (
          <div className="px-3 py-2 rounded-lg text-xs border bg-rose-50 border-rose-200 text-rose-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-600">
            <CalendarDays className="w-4 h-4" />
            <span className="text-xs font-semibold">Holidays</span>
          </div>
          <input
            type="number"
            min={1900}
            max={2200}
            value={year}
            onChange={(event) => setYear(Number(event.target.value) || year)}
            className="w-24 text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
          />
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading holidays…
          </div>
        ) : holidays.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No holidays configured for {year}.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {holidays.map((holiday) => (
              <li
                key={holiday.id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-800">{holiday.name}</p>
                  <p className="text-[10px] text-slate-400">{formatDate(holiday.date)}</p>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setForm({ id: holiday.id, date: holiday.date, name: holiday.name })
                    }
                    disabled={saving}
                    icon={<Pencil className="w-3.5 h-3.5" />}
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void remove(holiday)}
                    disabled={saving}
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={submit} className="space-y-3 border-t border-slate-100 pt-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                className="block text-xs font-medium text-slate-700 mb-1"
                htmlFor="holiday-date"
              >
                Date
              </label>
              <input
                id="holiday-date"
                type="date"
                required
                value={form.date}
                onChange={(event) => setForm({ ...form, date: event.target.value })}
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-slate-700 mb-1"
                htmlFor="holiday-name"
              >
                Name
              </label>
              <input
                id="holiday-name"
                required
                maxLength={120}
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            {form.id && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setForm(EMPTY_FORM)}
                disabled={saving}
              >
                Clear
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              disabled={saving}
              icon={
                saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )
              }
            >
              {form.id ? 'Save holiday' : 'Add holiday'}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  );
};

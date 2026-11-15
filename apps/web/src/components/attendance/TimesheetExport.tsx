import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { ApiError } from '../../lib/api';
import { downloadTimesheet } from '../../lib/attendance';
import { todayInTimeZone } from '../../lib/utils';

function monthStart(timeZone: string): string {
  return `${todayInTimeZone(timeZone).slice(0, 7)}-01`;
}

export const TimesheetExport: React.FC<{ timeZone: string }> = ({ timeZone }) => {
  const [from, setFrom] = useState(() => monthStart(timeZone));
  const [to, setTo] = useState(() => todayInTimeZone(timeZone));
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const { blob, filename } = await downloadTimesheet({ from, to });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename ?? `timesheet-${from}-${to}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not export the timesheet.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <input
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          aria-label="Timesheet start date"
          className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-700"
        />
        <span className="text-xs text-slate-400">to</span>
        <input
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          aria-label="Timesheet end date"
          className="text-xs bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-slate-700"
        />
        <Button
          variant="outline"
          size="sm"
          icon={
            downloading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )
          }
          onClick={() => void download()}
          disabled={downloading}
        >
          Export CSV
        </Button>
      </div>
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
    </div>
  );
};

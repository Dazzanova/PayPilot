import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, MapPin, Pencil, Plus, Users } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { ApiError } from '../../lib/api';
import {
  assignEmployeeOffice,
  createOffice,
  getAttendanceSettings,
  listOffices,
  updateAttendanceSettings,
  updateOffice,
} from '../../lib/attendance';
import { listEmployees } from '../../lib/employees';
import type { EmployeeDto, OfficeLocationDto } from '../../types';

interface LocationsPanelProps {
  open: boolean;
  onClose: () => void;
}

interface OfficeFormState {
  id: string | null;
  name: string;
  latitude: string;
  longitude: string;
  radiusMeters: string;
  isActive: boolean;
}

const EMPTY_FORM: OfficeFormState = {
  id: null,
  name: '',
  latitude: '',
  longitude: '',
  radiusMeters: '150',
  isActive: true,
};

export const LocationsPanel: React.FC<LocationsPanelProps> = ({ open, onClose }) => {
  const [offices, setOffices] = useState<OfficeLocationDto[]>([]);
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [timezone, setTimezone] = useState('UTC');
  const [mode, setMode] = useState<'list' | 'form' | 'assign'>('list');
  const [form, setForm] = useState<OfficeFormState>(EMPTY_FORM);
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [officeResult, settings] = await Promise.all([
        listOffices(),
        getAttendanceSettings(),
      ]);
      setOffices(officeResult.offices);
      setGeofenceEnabled(settings.geofenceEnabled);
      setTimezone(settings.timezone);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setMode('list');
      setError(null);
      void load();
    }
  }, [open, load]);

  const loadEmployees = useCallback(async (term: string) => {
    setError(null);
    try {
      const result = await listEmployees({ page: 1, pageSize: 100, search: term });
      setEmployees(result.employees);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load employees.');
    }
  }, []);

  const toggleGeofence = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const settings = await updateAttendanceSettings({ geofenceEnabled: enabled });
      setGeofenceEnabled(settings.geofenceEnabled);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the geofence setting.');
    } finally {
      setSaving(false);
    }
  };

  const startCreate = () => {
    setForm(EMPTY_FORM);
    setError(null);
    setMode('form');
  };

  const startEdit = (office: OfficeLocationDto) => {
    setForm({
      id: office.id,
      name: office.name,
      latitude: office.latitude,
      longitude: office.longitude,
      radiusMeters: String(office.radiusMeters),
      isActive: office.isActive,
    });
    setError(null);
    setMode('form');
  };

  const useCurrentLocation = () => {
    if (!('geolocation' in navigator)) {
      setError('Geolocation is not available in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        setForm((current) => ({
          ...current,
          latitude: position.coords.latitude.toFixed(6),
          longitude: position.coords.longitude.toFixed(6),
        })),
      () => setError('Could not read your current location.'),
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const saveOffice = async () => {
    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const radiusMeters = Number(form.radiusMeters);

    if (
      !form.name.trim() ||
      !form.latitude.trim() ||
      !form.longitude.trim() ||
      !form.radiusMeters.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(radiusMeters) ||
      radiusMeters < 25 ||
      radiusMeters > 5000
    ) {
      setError('Enter a name, valid coordinates, and a radius between 25 and 5000 metres.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (form.id) {
        await updateOffice(form.id, {
          name: form.name.trim(),
          latitude,
          longitude,
          radiusMeters,
          isActive: form.isActive,
        });
      } else {
        await createOffice({
          name: form.name.trim(),
          latitude,
          longitude,
          radiusMeters,
        });
      }
      await load();
      setMode('list');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save the office.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (office: OfficeLocationDto) => {
    setSaving(true);
    setError(null);
    try {
      await updateOffice(office.id, { isActive: !office.isActive });
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the office.');
    } finally {
      setSaving(false);
    }
  };

  const openAssignments = async () => {
    setMode('assign');
    setSearch('');
    await loadEmployees('');
  };

  const changeAssignment = async (employeeId: string, officeLocationId: string) => {
    setError(null);
    try {
      await assignEmployeeOffice(employeeId, officeLocationId || null);
      setEmployees((current) =>
        current.map((employee) =>
          employee.id === employeeId
            ? { ...employee, officeLocationId: officeLocationId || null }
            : employee
        )
      );
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not assign the employee.');
    }
  };

  return (
    <Modal
      open={open}
      title="Locations & Geofence"
      description="Configure office sites and optional geofence enforcement."
      onClose={onClose}
      className="max-w-3xl"
    >
      {error && (
        <div className="mx-6 mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading locations…
        </div>
      ) : mode === 'form' ? (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">
              {form.id ? 'Edit office' : 'New office'}
            </h3>
            <Button
              variant="ghost"
              size="sm"
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => setMode('list')}
            >
              Back
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-slate-700">
              Name
              <input
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Radius (metres)
              <input
                type="number"
                min={25}
                max={5000}
                value={form.radiusMeters}
                onChange={(event) => setForm((current) => ({ ...current, radiusMeters: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Latitude
              <input
                value={form.latitude}
                onChange={(event) => setForm((current) => ({ ...current, latitude: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
            <label className="text-xs font-medium text-slate-700">
              Longitude
              <input
                value={form.longitude}
                onChange={(event) => setForm((current) => ({ ...current, longitude: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              icon={<MapPin className="w-3.5 h-3.5" />}
              onClick={useCurrentLocation}
            >
              Use my current location
            </Button>
            {form.id && (
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) => setForm((current) => ({ ...current, isActive: event.target.checked }))}
                />
                Active
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode('list')}>Cancel</Button>
            <Button
              onClick={() => void saveOffice()}
              disabled={saving}
              icon={saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            >
              {form.id ? 'Save changes' : 'Create office'}
            </Button>
          </div>
        </div>
      ) : mode === 'assign' ? (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-800">Assign employees</h3>
            <Button
              variant="ghost"
              size="sm"
              icon={<ArrowLeft className="w-3.5 h-3.5" />}
              onClick={() => setMode('list')}
            >
              Back
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search employees"
              className="flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
            />
            <Button variant="outline" size="sm" onClick={() => void loadEmployees(search)}>
              Search
            </Button>
          </div>

          <p className="text-[11px] text-slate-500">
            Unassigned employees may punch at any active office. Assigning an employee limits
            geofence checks to that office.
          </p>

          <div className="max-h-80 space-y-2 overflow-y-auto">
            {employees.map((employee) => (
              <div
                key={employee.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-2"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    {employee.firstName} {employee.lastName}
                  </p>
                  <p className="text-[10px] text-slate-400">{employee.employeeNumber}</p>
                </div>
                <select
                  value={employee.officeLocationId ?? ''}
                  onChange={(event) => void changeAssignment(employee.id, event.target.value)}
                  className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
                >
                  <option value="">Any active office</option>
                  {offices
                    .filter((office) => office.isActive)
                    .map((office) => (
                      <option key={office.id} value={office.id}>{office.name}</option>
                    ))}
                </select>
              </div>
            ))}
            {employees.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-500">No employees found.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">Geofence enforcement</p>
              <p className="text-[11px] text-slate-500">
                When on, clock-in and clock-out require a location inside an allowed office.
              </p>
            </div>
            <input
              type="checkbox"
              checked={geofenceEnabled}
              onChange={(event) => void toggleGeofence(event.target.checked)}
              disabled={saving}
              className="h-4 w-4"
              aria-label="Enable geofence enforcement"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">Timezone: {timezone}</p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={<Users className="w-3.5 h-3.5" />}
                onClick={() => void openAssignments()}
              >
                Assign employees
              </Button>
              <Button
                size="sm"
                icon={<Plus className="w-3.5 h-3.5" />}
                onClick={startCreate}
              >
                Add office
              </Button>
            </div>
          </div>

          {offices.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No office locations yet.</p>
          ) : (
            <div className="space-y-2">
              {offices.map((office) => (
                <div
                  key={office.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-semibold text-slate-800">{office.name}</p>
                      <Badge variant={office.isActive ? 'success' : 'neutral'} size="sm">
                        {office.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {office.latitude}, {office.longitude} · {office.radiusMeters} m ·{' '}
                      {office.assignedEmployees} assigned
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Pencil className="w-3.5 h-3.5" />}
                      onClick={() => startEdit(office)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void toggleActive(office)}
                      disabled={saving}
                    >
                      {office.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

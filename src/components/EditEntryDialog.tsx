import { useState } from 'react';
import { Dialog, dangerButton, ghostButton, primaryButton } from './Dialog';
import { EntryFormFields, formToEntryFields, validateForm, type EntryForm } from './AddSheet';
import { sanitizeIconOverride, type Entry } from '../core/entries';
import { useVault } from '../state/vault-store';
import { toast } from '../state/toast';

export function EditEntryDialog({ entry, onClose }: { entry: Entry | null; onClose: () => void }) {
  const updateEntry = useVault((s) => s.updateEntry);
  const [form, setForm] = useState<EntryForm | null>(null);
  const [formEntryId, setFormEntryId] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);

  // Initialize the form when a (different) entry is opened - keyed by id, so
  // keystrokes inside the dialog are never clobbered by re-renders.
  if (entry && formEntryId !== entry.id) {
    setFormEntryId(entry.id);
    setForm({
      issuer: entry.issuer,
      label: entry.label,
      secret: entry.secret,
      type: entry.type,
      algorithm: entry.algorithm,
      digits: entry.digits,
      period: entry.period,
      counter: entry.counter,
      icon: entry.icon,
      iconUrl: entry.iconUrl,
      domain: entry.domain ?? '',
      note: entry.note ?? '',
      group: entry.group ?? '',
    });
  }
  if (!entry) {
    if (formEntryId !== null) setFormEntryId(null);
    return null;
  }
  if (!form) return null;

  const set = (patch: Partial<EntryForm>) => setForm((f) => ({ ...f!, ...patch }));

  const save = async () => {
    const problem = validateForm(form);
    if (problem) {
      toast(problem, 'error');
      return;
    }
    setSaving(true);
    try {
      await updateEntry(entry.id, {
        ...formToEntryFields(form),
        // reset first so "Auto" clears the override; sanitize then re-adds it
        icon: undefined,
        iconUrl: undefined,
        ...sanitizeIconOverride(form.icon, form.iconUrl),
      });
      toast('Saved', 'success');
      setForm(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`Edit ${entry.issuer || entry.label || 'entry'}`} width={430}>
      <EntryFormFields form={form} set={set} showAdvanced={advanced} />
      <div className="mt-1 flex items-center justify-between">
        <button className="text-[12px] font-medium text-accent-text" onClick={() => setAdvanced((v) => !v)}>
          {advanced ? 'Hide advanced' : 'Advanced options'}
        </button>
        <div className="flex gap-2">
          <button className={ghostButton} onClick={onClose}>
            Cancel
          </button>
          <button className={primaryButton} onClick={save} disabled={saving}>
            Save
          </button>
        </div>
      </div>
    </Dialog>
  );
}

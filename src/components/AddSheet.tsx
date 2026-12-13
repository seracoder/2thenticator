import { useState } from 'react';
import { Dialog, Field, ghostButton, inputClass, primaryButton } from './Dialog';
import { ScanQr } from './ScanQr';
import { IconPickerField } from './IconPicker';
import { cx } from './cx';
import { base32Decode, normalizeSecret } from '../core/base32';
import { classifyQrPayload, parseOtpauthUriSmart } from '../core/uri';
import { groupNames, sanitizeIconOverride } from '../core/entries';
import { importEntries, type ImportResult } from '../core/importers';
import { normalizeDomain } from '../core/domain';
import { parseMigrationMeta } from '../core/migration';
import type { OtpAlgorithm, OtpType } from '../core/otp';
import { useVault } from '../state/vault-store';
import { toast } from '../state/toast';

export interface EntryForm {
  issuer: string;
  label: string;
  secret: string;
  type: OtpType;
  algorithm: OtpAlgorithm;
  digits: number;
  period: number;
  counter: number | undefined;
  icon: string | undefined;
  iconUrl: string | undefined;
  domain: string;
  note: string;
  group: string;
}

export const emptyForm: EntryForm = {
  issuer: '',
  label: '',
  secret: '',
  type: 'totp',
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  counter: undefined,
  icon: undefined,
  iconUrl: undefined,
  domain: '',
  note: '',
  group: '',
};

export function EntryFormFields({
  form,
  set,
  showAdvanced,
}: {
  form: EntryForm;
  set: (patch: Partial<EntryForm>) => void;
  showAdvanced: boolean;
}) {
  const entries = useVault((s) => s.entries);
  const groups = groupNames(entries);
  return (
    <>
      <Field label="Issuer" hint="The service name - used to pick the icon automatically (e.g. Google, GitHub, Cloudflare).">
        <input className={inputClass} value={form.issuer} placeholder="GitHub" onChange={(e) => set({ issuer: e.target.value })} />
      </Field>
      <Field
        label="Website (optional)"
        hint="Shows this code first on that site, and warns before filling a look-alike page."
      >
        <input
          className={inputClass}
          value={form.domain}
          placeholder="github.com"
          spellCheck={false}
          autoCapitalize="off"
          onChange={(e) => set({ domain: e.target.value })}
        />
      </Field>
      <IconPickerField
        issuer={form.issuer}
        icon={form.icon}
        iconUrl={form.iconUrl}
        onChange={(next) => set({ icon: next.icon, iconUrl: next.iconUrl })}
      />
      <Field label="Account label">
        <input className={inputClass} value={form.label} placeholder="you@example.com" onChange={(e) => set({ label: e.target.value })} />
      </Field>
      <Field label="Secret key (base32)">
        <input
          className={cx(inputClass, 'font-mono')}
          value={form.secret}
          placeholder="JBSWY3DPEHPK3PXP"
          spellCheck={false}
          onChange={(e) => set({ secret: e.target.value })}
        />
      </Field>
      {showAdvanced && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-line p-3">
          <div className="col-span-2">
            <Field label="Group (optional)">
              <input
                className={inputClass}
                value={form.group}
                list="entry-groups"
                placeholder="Work, Personal, Gaming…"
                onChange={(e) => set({ group: e.target.value })}
              />
              <datalist id="entry-groups">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </Field>
            <Field label="Notes (optional)" hint="Stored encrypted. Handy for where the recovery codes are kept.">
              <textarea
                className={cx(inputClass, 'h-16 resize-y')}
                value={form.note}
                maxLength={4000}
                onChange={(e) => set({ note: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Type">
            <select className={inputClass} value={form.type} onChange={(e) => set({ type: e.target.value as OtpType })}>
              <option value="totp">TOTP (time-based)</option>
              <option value="hotp">HOTP (counter)</option>
              <option value="steam">Steam Guard</option>
            </select>
          </Field>
          <Field label="Algorithm">
            <select
              className={inputClass}
              value={form.algorithm}
              onChange={(e) => set({ algorithm: e.target.value as OtpAlgorithm })}
            >
              <option value="SHA1">SHA-1</option>
              <option value="SHA256">SHA-256</option>
              <option value="SHA512">SHA-512</option>
            </select>
          </Field>
          {form.type === 'hotp' ? (
            <Field label="Counter">
              <input
                type="number"
                className={inputClass}
                value={form.counter ?? 0}
                min={0}
                onChange={(e) => set({ counter: Math.max(0, Number(e.target.value)) })}
              />
            </Field>
          ) : (
            form.type !== 'steam' && (
              <Field label="Period (seconds)">
                <input
                  type="number"
                  className={inputClass}
                  value={form.period}
                  min={1}
                  onChange={(e) => set({ period: Math.max(1, Number(e.target.value) || 30) })}
                />
              </Field>
            )
          )}
          {form.type !== 'steam' && (
            <Field label="Digits">
              <select className={inputClass} value={form.digits} onChange={(e) => set({ digits: Number(e.target.value) })}>
                <option value={6}>6</option>
                <option value={7}>7</option>
                <option value={8}>8</option>
              </select>
            </Field>
          )}
        </div>
      )}
    </>
  );
}

export function validateForm(form: EntryForm): string | null {
  if (!form.secret.trim()) return 'The secret key is required';
  try {
    normalizeSecret(form.secret);
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid secret';
  }
  if (form.type === 'hotp' && (form.counter === undefined || Number.isNaN(form.counter))) {
    return 'HOTP needs a counter value';
  }
  if (form.domain.trim() && !normalizeDomain(form.domain)) {
    return 'Website should look like example.com';
  }
  if (form.iconUrl && !/^(https:\/\/|data:image\/)/i.test(form.iconUrl.trim())) {
    return 'Icon URL must start with https:// (or upload an image)';
  }
  return null;
}

/** Form values -> the entry fields they map to (shared by Add and Edit). */
export function formToEntryFields(form: EntryForm) {
  return {
    issuer: form.issuer.trim(),
    label: form.label.trim(),
    secret: normalizeSecret(form.secret),
    type: form.type,
    algorithm: form.algorithm,
    digits: form.type === 'steam' ? 5 : form.digits,
    period: form.period,
    counter: form.type === 'hotp' ? (form.counter ?? 0) : undefined,
    domain: normalizeDomain(form.domain) || undefined,
    note: form.note.trim() || undefined,
    group: form.group.trim() || undefined,
  };
}

export function applyParsedToForm(parsed: ReturnType<typeof parseOtpauthUriSmart>): EntryForm {
  return {
    ...emptyForm,
    issuer: parsed.issuer,
    label: parsed.label,
    secret: parsed.secret,
    type: parsed.type,
    algorithm: parsed.algorithm,
    digits: parsed.digits,
    period: parsed.period,
    counter: parsed.counter,
  };
}

/** A plain base32 secret: at least 8 chars, only A-Z/2-7 (spaces/dashes/padding allowed). */
function looksLikeSecret(raw: string): boolean {
  try {
    const s = normalizeSecret(raw);
    base32Decode(s);
    return s.length >= 8;
  } catch {
    return false;
  }
}

interface PendingMigration {
  result: ImportResult;
  batch: { index: number; size: number } | null;
}

/** The "New" dialog: paste URI / manual details / scan a QR from the screen. */
export function AddSheet({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved?: () => void }) {
  const addEntry = useVault((s) => s.addEntry);
  const addEntries = useVault((s) => s.addEntries);
  const existing = useVault((s) => s.entries);
  const [tab, setTab] = useState<'details' | 'scan'>('details');
  const [form, setForm] = useState<EntryForm>(emptyForm);
  const [uri, setUri] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [migration, setMigration] = useState<PendingMigration | null>(null);

  const set = (patch: Partial<EntryForm>) => setForm((f) => ({ ...f, ...patch }));

  /** Handles any scanned/pasted payload: a single account, or a Google Authenticator export. */
  const handleRaw = (raw: string) => {
    const kind = classifyQrPayload(raw);
    try {
      if (kind === 'migration') {
        const result = importEntries(raw, existing, 'google-authenticator');
        if (result.entries.length === 0 && result.duplicateIds.size === 0) {
          toast('No accounts found in that Google Authenticator export', 'error');
          return;
        }
        let batch: PendingMigration['batch'] = null;
        try {
          const meta = parseMigrationMeta(decodeURIComponent(raw.match(/data=([^&\s]+)/i)![1]!));
          if (meta.batchSize > 1) batch = { index: meta.batchIndex, size: meta.batchSize };
        } catch {
          /* batch info is optional */
        }
        setMigration({ result, batch });
        setTab('scan');
      } else if (kind === 'otpauth') {
        setForm(applyParsedToForm(parseOtpauthUriSmart(raw)));
        setTab('details');
        setUri('');
        toast('Parsed - review and save', 'success');
      } else if (looksLikeSecret(raw)) {
        // A bare base32 secret (e.g. JBSWY3DPEHPK3PXP) pasted into the link box.
        setForm((f) => ({ ...f, secret: normalizeSecret(raw) }));
        setUri('');
        toast('Secret filled in - add the issuer and save', 'success');
      } else {
        toast('Not an otpauth:// link or a base32 secret', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not parse that code', 'error');
    }
  };

  const confirmMigration = async () => {
    if (!migration) return;
    const { result, batch } = migration;
    await addEntries(result.entries);
    setMigration(null);
    const more = batch && batch.index + 1 < batch.size;
    toast(`Imported ${result.entries.length} account${result.entries.length === 1 ? '' : 's'}`, 'success');
    if (more) {
      toast(`Google split the export into ${batch!.size} QR codes - scan the next one`, 'info');
    } else {
      onSaved?.();
      onClose();
    }
  };

  const save = async () => {
    const problem = validateForm(form);
    if (problem) {
      toast(problem, 'error');
      return;
    }
    setSaving(true);
    try {
      await addEntry({
        ...formToEntryFields(form),
        ...sanitizeIconOverride(form.icon, form.iconUrl),
      });
      toast(`${form.issuer || form.label || 'Entry'} added`, 'success');
      setForm(emptyForm);
      setUri('');
      setTab('details');
      onSaved?.();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} title="New entry" width={430}>
      <div className="mb-4 flex gap-1 rounded-lg bg-surface2 p-1 text-[12px] font-medium">
        {(
          [
            ['details', 'Paste / manual'],
            ['scan', 'Scan QR'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            className={cx(
              'flex-1 rounded-md py-1.5 transition-colors',
              tab === key ? 'bg-surface text-ink shadow-card' : 'text-ink2 hover:text-ink',
            )}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {migration && (
        <div className="mb-3 rounded-xl border border-accent/50 bg-accent-soft p-3 text-[13px]" role="status">
          <p className="font-semibold">
            Google Authenticator export: {migration.result.entries.length} account
            {migration.result.entries.length === 1 ? '' : 's'}
            {migration.batch ? ` (QR ${migration.batch.index + 1} of ${migration.batch.size})` : ''}
          </p>
          <p className="mt-0.5 text-[12px] text-ink2">
            {migration.result.duplicateIds.size > 0 && `${migration.result.duplicateIds.size} already in your vault will be skipped. `}
            {migration.result.failed > 0 && `${migration.result.failed} could not be read. `}
            {migration.result.entries.slice(0, 4).map((e) => e.issuer || e.label).join(', ')}
            {migration.result.entries.length > 4 ? '…' : ''}
          </p>
          <div className="mt-2 flex gap-2">
            <button className={primaryButton} disabled={migration.result.entries.length === 0} onClick={confirmMigration}>
              Add {migration.result.entries.length}
            </button>
            <button className={ghostButton} onClick={() => setMigration(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {tab === 'details' ? (
        <>
          <Field label="otpauth:// link or secret" hint="Paste an otpauth:// link, a Google Authenticator export link, or just the secret key, then press Use.">
            <div className="flex gap-2">
              <input
                className={cx(inputClass, 'font-mono text-[12px]')}
                value={uri}
                placeholder="otpauth://… or JBSWY3DPEHPK3PXP"
                spellCheck={false}
                onChange={(e) => setUri(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRaw(uri.trim())}
              />
              <button className={ghostButton} onClick={() => handleRaw(uri.trim())} disabled={!uri.trim()}>
                Use
              </button>
            </div>
          </Field>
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
        </>
      ) : (
        <ScanQr onRaw={handleRaw} />
      )}
    </Dialog>
  );
}

import { useRef, useState } from 'react';
import { Dialog, Field, ghostButton, inputClass, primaryButton, dangerButton } from '../components/Dialog';
import { PasswordField } from '../components/PasswordField';
import { NewPasswordFields, validateNewPassword } from '../components/NewPassword';
import { createBackupFile, parseBackupFile, verifyBackupFile } from '../core/backup';
import {
  FORMAT_LABELS,
  decryptImport,
  detectFormat,
  dupKey,
  exportOtpauthList,
  exportPlainJson,
  importEntries,
  isEncryptedFormat,
  type ImportFormat,
  type ImportResult,
} from '../core/importers';
import { WrongPasswordError } from '../core/encrypted-imports';
import { decodeQr } from '../core/qr';
import { activeEntries, newId, type Entry } from '../core/entries';
import { useSettings } from '../state/settings';
import { useVault } from '../state/vault-store';
import { toast } from '../state/toast';

function download(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

const SELECTABLE = (Object.keys(FORMAT_LABELS) as ImportFormat[]).filter((f) => f !== 'unknown');

export function DataView() {
  const entries = useVault((s) => s.entries);
  const addEntries = useVault((s) => s.addEntries);
  const lastBackupAt = useSettings((s) => s.lastBackupAt);
  const updateSettings = useSettings((s) => s.update);
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [format, setFormat] = useState<ImportFormat | 'auto'>('auto');
  const [result, setResult] = useState<ImportResult | null>(null);

  // encrypted import (Aegis / 2FAS / Proton)
  const [encrypted, setEncrypted] = useState<{ text: string; format: ImportFormat } | null>(null);
  const [importPw, setImportPw] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importPwError, setImportPwError] = useState<string | null>(null);

  // backups
  const [backupPwOpen, setBackupPwOpen] = useState(false);
  const [backupPw, setBackupPw] = useState('');
  const [backupConfirm, setBackupConfirm] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restorePw, setRestorePw] = useState('');
  const [restoreFile, setRestoreFile] = useState<string | null>(null);

  const doImport = (raw: string) => {
    const source = raw.trim();
    if (!source) {
      toast('Nothing to import', 'error');
      return;
    }
    const detected = format === 'auto' ? detectFormat(source) : format;
    if (isEncryptedFormat(detected)) {
      setEncrypted({ text: source, format: detected });
      setImportPw('');
      setImportPwError(null);
      return;
    }
    const res = importEntries(source, entries, detected);
    if (res.format === 'unknown' || (res.entries.length === 0 && res.failed === 0 && res.duplicateIds.size === 0)) {
      toast('Could not recognize the format', 'error');
      return;
    }
    setResult(res);
  };

  const submitEncryptedImport = async () => {
    if (!encrypted) return;
    setImportBusy(true);
    setImportPwError(null);
    try {
      const plain = await decryptImport(encrypted.text, encrypted.format, importPw);
      const res = importEntries(plain.text, entries, plain.format);
      setEncrypted(null);
      setImportPw('');
      if (res.entries.length === 0 && res.failed === 0 && res.duplicateIds.size === 0) {
        toast('Decrypted, but no accounts were found inside', 'error');
        return;
      }
      setResult(res);
    } catch (err) {
      setImportPwError(err instanceof WrongPasswordError ? 'Wrong password.' : 'Could not read that file.');
    } finally {
      setImportBusy(false);
    }
  };

  const applyImport = async () => {
    if (!result) return;
    await addEntries(result.entries);
    toast(`Imported ${result.entries.length} entr${result.entries.length === 1 ? 'y' : 'ies'}`, 'success');
    setResult(null);
    setText('');
  };

  const onFile = async (file: File) => {
    if (file.type.startsWith('image/')) {
      // A screenshot / photo of an export QR code (e.g. Google Authenticator "Export accounts").
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error('read failed'));
        r.readAsDataURL(file);
      });
      const decoded = await decodeQr(dataUrl).catch(() => null);
      if (!decoded) {
        toast('No QR code found in that image', 'error');
        return;
      }
      setText(decoded);
      doImport(decoded);
      return;
    }
    const raw = await file.text();
    if (raw.includes('2thenticator-backup')) {
      setRestoreFile(raw);
      setRestorePw('');
      setRestoreOpen(true);
    } else {
      setText(raw);
      doImport(raw);
    }
  };

  const exportEncrypted = async () => {
    const problem = validateNewPassword(backupPw, backupConfirm);
    if (problem) {
      setBackupError(problem);
      return;
    }
    setBackupBusy(true);
    setBackupError(null);
    try {
      const live = activeEntries(entries);
      const file = await createBackupFile(backupPw, live);
      // Prove the file can be opened with this password before we call it a backup.
      if (!(await verifyBackupFile(file, backupPw, live.length))) {
        setBackupError('Verification failed - the backup could not be read back. Nothing was saved.');
        return;
      }
      download(`2thenticator-backup-${new Date().toISOString().slice(0, 10)}.2thenticator.json`, JSON.stringify(file));
      await updateSettings({ lastBackupAt: Date.now(), backupSnoozedUntil: 0 });
      setBackupPwOpen(false);
      setBackupPw('');
      setBackupConfirm('');
      toast('Encrypted backup saved and verified', 'success');
    } catch {
      setBackupError('Could not create the backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const doRestore = async () => {
    if (!restoreFile) return;
    try {
      const parsed = await parseBackupFile(JSON.parse(restoreFile), restorePw);
      const added = await importRawEntries(parsed);
      toast(`Restored ${added} new entr${added === 1 ? 'y' : 'ies'} from backup`, 'success');
      setRestoreOpen(false);
      setRestorePw('');
      setRestoreFile(null);
    } catch {
      toast('Wrong password or corrupt backup', 'error');
    }
  };

  const importRawEntries = async (backupEntries: Entry[]): Promise<number> => {
    // Merge with duplicate suppression on secret+issuer+label; never reuse an id that's already taken.
    const keys = new Set(entries.filter((e) => !e.deletedAt).map(dupKey));
    const ids = new Set(entries.map((e) => e.id));
    const fresh = backupEntries
      .filter((e) => {
        const key = dupKey(e);
        if (keys.has(key)) return false;
        keys.add(key);
        return true;
      })
      .map((e) => {
        if (ids.has(e.id)) return { ...e, id: newId() };
        ids.add(e.id);
        return e;
      });
    await addEntries(fresh);
    return fresh.length;
  };

  return (
    <section>
      <h1 className="mb-5 text-[20px] font-bold">Import / Export</h1>

      <div className="card mb-4 p-5">
        <h2 className="text-[15px] font-semibold">Import</h2>
        <p className="mt-1 text-[12px] leading-relaxed text-ink2">
          Google Authenticator (export QR - paste the link or drop a screenshot) · Aegis, 2FAS and Proton Authenticator
          (plain <i>and</i> password-protected) · andOTP · Bitwarden JSON · Steam maFile · otpauth:// lists · plain base32 secrets.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className={ghostButton} onClick={() => fileRef.current?.click()}>
            Choose file or QR image…
          </button>
          <select
            className={`${inputClass} w-60`}
            value={format}
            aria-label="Import format"
            onChange={(e) => setFormat(e.target.value as ImportFormat | 'auto')}
          >
            <option value="auto">Auto-detect format</option>
            {SELECTABLE.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABELS[f]}
              </option>
            ))}
          </select>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.txt,.2thenticator.json,text/plain,application/json,image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) await onFile(file);
            }}
          />
        </div>
        <textarea
          className={`${inputClass} mt-3 h-28 font-mono text-[12px]`}
          placeholder="…or paste here (otpauth:// URIs, exported JSON, one base32 secret per line)"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-3 flex items-center gap-2">
          <button className={primaryButton} onClick={() => doImport(text)}>
            Preview import
          </button>
        </div>

        {result && (
          <div className="anim-pop mt-3 rounded-xl border border-line bg-surface2 p-3 text-[13px]">
            <p>
              <b>{result.entries.length}</b> entries ready to add ({FORMAT_LABELS[result.format]}).
              {result.duplicateIds.size > 0 && <> {result.duplicateIds.size} duplicates skipped.</>}
              {result.failed > 0 && <span className="text-danger"> {result.failed} could not be parsed.</span>}
            </p>
            <div className="mt-2 flex gap-2">
              <button className={primaryButton} onClick={applyImport} disabled={result.entries.length === 0}>
                Add to vault
              </button>
              <button className={ghostButton} onClick={() => setResult(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card p-5">
        <h2 className="text-[15px] font-semibold">Export</h2>
        <p className="mt-1 text-[12px] text-ink2">
          Keep encrypted backups somewhere safe - they are the only way back if this browser profile is lost. Plain
          exports are unencrypted: handle with care.
        </p>
        <p className="mt-1 text-[12px] text-ink2">
          Last encrypted backup: <b>{lastBackupAt ? new Date(lastBackupAt).toLocaleString() : 'never'}</b>
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            className={primaryButton}
            onClick={() => {
              setBackupError(null);
              setBackupPwOpen(true);
            }}
          >
            Encrypted backup…
          </button>
          <button
            className={dangerButton}
            onClick={() => {
              if (confirm('Export ALL codes as UNENCRYPTED JSON? Anyone with this file can log into your accounts.')) {
                download('2thenticator-plain.json', exportPlainJson(activeEntries(entries)));
              }
            }}
          >
            Plain JSON
          </button>
          <button
            className={dangerButton}
            onClick={() => {
              if (confirm('Export ALL codes as an UNENCRYPTED otpauth:// list? Anyone with this file can log into your accounts.')) {
                download('2thenticator-otpauth.txt', exportOtpauthList(activeEntries(entries)), 'text/plain');
              }
            }}
          >
            otpauth:// list
          </button>
        </div>
        <p className="mt-2 text-[12px] text-ink3">{activeEntries(entries).length} entries will be exported (trash excluded).</p>
      </div>

      <Dialog open={backupPwOpen} onClose={() => setBackupPwOpen(false)} title="Create encrypted backup">
        <p className="mb-3 text-[12px] leading-relaxed text-ink2">
          Choose a password for this file. It is independent from your master password, and you will need it to restore.
          Store it somewhere other than this browser.
        </p>
        <NewPasswordFields
          password={backupPw}
          confirm={backupConfirm}
          onPassword={setBackupPw}
          onConfirm={setBackupConfirm}
          onEnter={exportEncrypted}
          autoFocus
          placeholder="Backup password"
          confirmPlaceholder="Confirm backup password"
        />
        {backupError && <p className="mt-2 text-[12px] font-medium text-danger">{backupError}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className={ghostButton} onClick={() => setBackupPwOpen(false)}>
            Cancel
          </button>
          <button className={primaryButton} disabled={!backupPw || !backupConfirm || backupBusy} onClick={exportEncrypted}>
            {backupBusy ? 'Encrypting & verifying…' : 'Download backup'}
          </button>
        </div>
      </Dialog>

      <Dialog open={restoreOpen} onClose={() => setRestoreOpen(false)} title="Restore encrypted backup">
        <Field label="Backup password">
          <PasswordField value={restorePw} onChange={setRestorePw} placeholder="Backup password" autoFocus onEnter={doRestore} autoComplete="current-password" />
        </Field>
        <div className="flex justify-end gap-2">
          <button className={ghostButton} onClick={() => setRestoreOpen(false)}>
            Cancel
          </button>
          <button className={primaryButton} disabled={!restorePw} onClick={doRestore}>
            Restore
          </button>
        </div>
      </Dialog>

      <Dialog open={encrypted !== null} onClose={() => setEncrypted(null)} title={`Password for ${encrypted ? FORMAT_LABELS[encrypted.format] : ''} export`}>
        <p className="mb-3 text-[12px] text-ink2">This export is password-protected. The password never leaves this page.</p>
        <Field label="Export password">
          <PasswordField
            value={importPw}
            onChange={setImportPw}
            placeholder="Export password"
            autoFocus
            onEnter={submitEncryptedImport}
            autoComplete="current-password"
            ariaLabel="Export password"
          />
        </Field>
        {importPwError && <p className="mb-2 text-[12px] font-medium text-danger">{importPwError}</p>}
        <div className="flex justify-end gap-2">
          <button className={ghostButton} onClick={() => setEncrypted(null)}>
            Cancel
          </button>
          <button className={primaryButton} disabled={!importPw || importBusy} onClick={submitEncryptedImport}>
            {importBusy ? 'Decrypting…' : 'Decrypt'}
          </button>
        </div>
      </Dialog>
    </section>
  );
}

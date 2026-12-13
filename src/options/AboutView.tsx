import { Logo } from '../components/Logo';
import { LINKS } from '../config/links';

const version = typeof chrome !== 'undefined' && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : '';

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-text underline-offset-2 hover:underline">
      {children}
    </a>
  );
}

export function AboutView() {
  return (
    <section>
      <h1 className="mb-5 text-[20px] font-bold">About</h1>
      <div className="card p-6">
        <div className="flex items-center justify-between">
          <Logo size={36} />
          {version && <span className="rounded-full bg-surface2 px-2.5 py-1 text-[12px] font-medium text-ink2">Version {version}</span>}
        </div>
        <p className="mt-4 max-w-lg text-[13px] leading-relaxed text-ink2">
          <b>2thenticator</b> is a local-first two-factor authenticator. Your secrets are encrypted with
          AES-256-GCM (key derived with Argon2id) and stored only in your browser's local storage.
          There is no account. Nothing leaves this device unless you switch on browser sync (Sync) or the
          optional icon lookups for unknown issuers (Appearance) - both are off by default, and synced data is
          encrypted with your master password first.
        </p>
        <ul className="mt-4 max-w-lg list-disc space-y-1 pl-5 text-[12.5px] text-ink2">
          <li>TOTP (RFC 6238), HOTP (RFC 4226) and Steam Guard codes with next-code preview</li>
          <li>Auto service icons from a bundled set of 130+ brands</li>
          <li>QR scan from screen capture, otpauth:// links, and imports from Google Authenticator, Aegis, 2FAS, Proton, andOTP, Bitwarden and Steam (including encrypted exports)</li>
          <li>Encrypted backups with reminders, groups and notes, trash with restore, auto-lock, clipboard auto-clear, site-aware autofill with a look-alike-page warning</li>
        </ul>
        <p className="mt-5 text-[12px] leading-relaxed text-ink3">
          Brand icons are rendered from Simple Icons (CC0) with additions from gilbarbara/logos and Font
          Awesome (CC BY 4.0); all trademarks belong to their respective owners and are used for
          identification only. This build was generated with assistance from ZCode.
        </p>
        <div className="mt-5 border-t border-line pt-4 text-[12px] leading-relaxed text-ink2">
          <p>
            Created by <b>{LINKS.author}</b> and contributors. Free and open source under the Apache License 2.0 - forks must keep
            the attribution in the NOTICE file.
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            <ExternalLink href={LINKS.repo}>Source code</ExternalLink>
            <ExternalLink href={LINKS.license}>License</ExternalLink>
            <ExternalLink href={LINKS.privacy}>Privacy policy</ExternalLink>
            <ExternalLink href={LINKS.issues}>Report a problem</ExternalLink>
          </p>
        </div>
      </div>
    </section>
  );
}

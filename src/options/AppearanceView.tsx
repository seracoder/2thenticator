import { useSettings } from '../state/settings';
import { Card, Toggle } from './SecurityView';
import { cx } from '../components/cx';

export function AppearanceView() {
  const settings = useSettings();
  const update = useSettings((s) => s.update);

  return (
    <section>
      <h1 className="mb-5 text-[20px] font-bold">Appearance</h1>
      <div className="space-y-3">
        <Card title="Theme" description="Follow the system, or force light / dark.">
          <div className="flex gap-1 rounded-lg bg-surface2 p-1">
            {(['system', 'light', 'dark'] as const).map((t) => (
              <button
                key={t}
                className={cx(
                  'rounded-md px-3 py-1.5 text-[12.5px] font-medium capitalize transition-colors',
                  settings.theme === t ? 'bg-surface text-ink shadow-card' : 'text-ink2 hover:text-ink',
                )}
                onClick={() => void update({ theme: t })}
              >
                {t}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Default layout" description="Card layout used in the manager. The popup always uses the compact list.">
          <div className="flex gap-1 rounded-lg bg-surface2 p-1">
            {(['list', 'grid'] as const).map((v) => (
              <button
                key={v}
                className={cx(
                  'rounded-md px-3 py-1.5 text-[12.5px] font-medium capitalize transition-colors',
                  settings.view === v ? 'bg-surface text-ink shadow-card' : 'text-ink2 hover:text-ink',
                )}
                onClick={() => void update({ view: v })}
              >
                {v}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Toolbar badge" description="Show the countdown seconds on the extension icon.">
          <Toggle checked={settings.badgeCountdown} onChange={(v) => void update({ badgeCountdown: v })} label="Toolbar badge" />
        </Card>

        <Card
          title="Fetch icons for unknown services"
          description="Off by default, so nothing leaves your browser. When on, issuers without a bundled icon are looked up on the Simple Icons CDN, DuckDuckGo and Google favicons - which reveals the names of your services to those sites."
        >
          <Toggle checked={settings.networkIcons} onChange={(v) => void update({ networkIcons: v })} label="Fetch icons for unknown services" />
        </Card>
      </div>
    </section>
  );
}

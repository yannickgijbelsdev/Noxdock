import PageHeader from '../components/PageHeader';
import BrandMark from '../components/BrandMark';
import { SettingsCard, ConnectorsCard } from './AgentPage';
import { MicrosoftCard, OdooCard, XinkCard } from './AdminPages';
import { LockKey } from '../lib/icons';

/*
 * Manager settings — only for the Manager account (also refused by Noxdock itself for anyone else):
 * Claude (key, model, on/off), the MCP connectors, Microsoft 365 (mail, calendars) and the Odoo connection.
 */
function Section({ brand, title, text, children }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        {brand && <BrandMark brand={brand} className="w-5 h-5" />}
        <p className="text-[13px] font-semibold uppercase tracking-wide text-zinc-500">{title}</p>
        {text && <p className="text-[12px] text-zinc-400 truncate">· {text}</p>}
      </div>
      {children}
    </section>
  );
}

export default function ManagerSettingsPage() {
  return (
    <div data-testid="manager-settings">
      <PageHeader title="Manager settings" subtitle="Keys and connections of Noxdock. Only you see this page — Noxdock refuses these settings to everyone else, admins included." />
      <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-zinc-900 text-white px-4 h-9 text-[12.5px]"><LockKey className="w-4 h-4" />Manager only</div>
      <div className="grid xl:grid-cols-2 gap-6 items-start">
        <div className="space-y-6">
          <Section brand="claude" title="Claude" text="the agent and flows"><SettingsCard /></Section>
          <Section title="MCP connectors" text="what the agent and flows may use"><ConnectorsCard /></Section>
        </div>
        <div className="space-y-6">
          <Section brand="microsoft" title="Microsoft 365" text="mailboxes and calendars"><MicrosoftCard /></Section>
          <Section brand="xink" title="Xink" text="e-mail signatures"><XinkCard /></Section>
          <Section brand="odoo" title="Odoo" text="customers, products, invoices, quotes"><OdooCard /></Section>
        </div>
      </div>
    </div>
  );
}

import { SettingsForm } from "@/components/settings-form";
import { SignOutButton } from "@/components/sign-out-button";
import { getBusinessSettings } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const settings = await getBusinessSettings();
  const configured = isSupabaseConfigured();
  return <><div className="page-heading"><div><p className="eyebrow">Your business</p><h1>Settings</h1><p className="subtle">These details are snapshotted onto finalized invoices.</p></div></div><SettingsForm settings={settings} />{configured && <div className="signout-row"><SignOutButton /></div>}</>;
}

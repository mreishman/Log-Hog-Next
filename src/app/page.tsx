import { redirect } from "next/navigation";
import { Dashboard } from "@/components/Dashboard";
import { getRawSettings } from "@/lib/config-service";
import { getSetupState } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function Home() {
  // A new install (or "Re-do Setup") goes through first-run setup first.
  if ((await getSetupState()) !== "finished") redirect("/setup");
  return <Dashboard initialRaw={await getRawSettings()} />;
}

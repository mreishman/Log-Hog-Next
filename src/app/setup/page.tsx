import { redirect } from "next/navigation";
import { SetupWizard } from "@/components/SetupWizard";
import { getRawSettings } from "@/lib/config-service";
import { getSetupState } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const state = await getSetupState();
  if (state === "finished") redirect("/");
  return <SetupWizard initialState={state} initialRaw={await getRawSettings()} />;
}

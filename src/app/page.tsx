import { Dashboard } from "@/components/Dashboard";
import { getRawSettings } from "@/lib/config-service";

export const dynamic = "force-dynamic";

export default async function Home() {
  return <Dashboard initialRaw={await getRawSettings()} />;
}

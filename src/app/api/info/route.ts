import { handle, json } from "@/lib/http";
import { appInfo } from "@/lib/jobs/service";

export function GET() {
  return handle(async () => json(appInfo()));
}

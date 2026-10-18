import { handle, json } from "@/lib/http";
import { listJobs } from "@/lib/jobs/repo";
import { BadRequest, createJob } from "@/lib/jobs/service";

export function GET() {
  return handle(async () => json(await listJobs()));
}

export function POST(req: Request) {
  return handle(async () => {
    const body = await req.json().catch(() => {
      throw new BadRequest("body must be JSON");
    });
    return json({ id: await createJob(body) }, 201);
  });
}

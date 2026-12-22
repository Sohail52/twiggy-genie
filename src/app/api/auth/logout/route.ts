import { publicRoute } from "@/lib/api";
import { stopSession } from "@/lib/session";

export const POST = publicRoute(stopSession);

import { getProfile, profileInput, updateProfile } from "@/commerce/accounts";
import { readJson, userRoute } from "@/lib/api";

export const GET = userRoute((userId) => getProfile(userId));

export const PUT = userRoute(async (userId, request) =>
  updateProfile(userId, await readJson(request, profileInput)),
);

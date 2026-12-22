import { searchRestaurants } from "@/commerce/search";
import { userRoute } from "@/lib/api";
import { parseSearchParams } from "@/lib/search-params";

export const GET = userRoute((userId, request) => {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  return searchRestaurants(userId, parseSearchParams(params));
});

import {
  addItemInput,
  addToCart,
  cartSettingsInput,
  clearCart,
  updateCartSettings,
  viewCart,
} from "@/commerce/cart";
import { readJson, userRoute } from "@/lib/api";

export const GET = userRoute((userId) => viewCart(userId));

export const POST = userRoute(async (userId, request) =>
  addToCart(userId, await readJson(request, addItemInput)),
);

export const PATCH = userRoute(async (userId, request) =>
  updateCartSettings(userId, await readJson(request, cartSettingsInput)),
);

export const DELETE = userRoute((userId) => clearCart(userId));

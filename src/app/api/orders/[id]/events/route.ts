import { trackOrder, type OrderView } from "@/commerce/orders";
import { userRoute } from "@/lib/api";

export const maxDuration = 300;

const MAX_OPEN_MS = 280_000;
/** Also catches changes the clock does not know about, such as a cancellation. */
const MAX_WAIT_MS = 10_000;

/**
 * Pushes an order's status as it changes. The stream sleeps until the next step
 * is due instead of asking the database all the time. Hosts limit how long a
 * request may stay open, so it closes early and the browser reconnects.
 */
export const GET = userRoute<{ id: string }>(async (userId, request, { id }) => {
  const first = await trackOrder(userId, id);
  const closeAt = Date.now() + MAX_OPEN_MS;
  const encoder = new TextEncoder();

  async function* updates(): AsyncGenerator<OrderView> {
    let order = first;
    yield order;
    while (order.nextStepAt && Date.now() < closeAt && !request.signal.aborted) {
      const wait = order.nextStepAt.getTime() - Date.now() + 100;
      await new Promise((done) => setTimeout(done, Math.min(Math.max(wait, 500), MAX_WAIT_MS)));
      const latest = await trackOrder(userId, id);
      if (latest.status !== order.status) yield latest;
      order = latest;
    }
  }

  const source = updates();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await source.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(`data: ${JSON.stringify(value)}\n\n`));
    },
  });
  return new Response(body, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" },
  });
});

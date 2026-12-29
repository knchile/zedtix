import "server-only";
import { q } from "./db";

/** Upgrades stay open until this long after the event starts, so people at the venue can still upgrade. */
export const UPGRADE_HOURS_AFTER_START = 12;

export type UpgradeTicket = { id: string; code: string; typeId: string; typeName: string; price: number; busy: boolean };
export type UpgradeTarget = { id: string; name: string; price: number; available: number };

/**
 * What a paid order can upgrade to. Empty when the event isn't on sale, the upgrade window
 * has closed, or no dearer ticket type has seats left.
 * A ticket that is part of an upgrade still being paid for is marked busy.
 */
export async function upgradeOptions(orderId: string): Promise<{ tickets: UpgradeTicket[]; targets: UpgradeTarget[] }> {
  const none = { tickets: [], targets: [] };
  const ev = (await q<{ id: string; open: boolean }>`
    SELECT e.id, (e.status = 'published' AND now() < e.starts_at + make_interval(hours => ${UPGRADE_HOURS_AFTER_START})) AS open
    FROM orders o JOIN events e ON e.id = o.event_id
    WHERE o.id = ${orderId} AND o.status = 'paid' AND o.kind = 'purchase'`)[0];
  if (!ev?.open) return none;

  const [tickets, types] = await Promise.all([
    q<UpgradeTicket>`
      SELECT k.id, k.code, t.id AS "typeId", t.name AS "typeName", t.price,
        EXISTS (
          SELECT 1 FROM upgrade_items u JOIN orders uo ON uo.id = u.order_id
          WHERE u.ticket_id = k.id AND (uo.status = 'pending' OR (uo.status = 'paid' AND u.applied_at IS NULL))
        ) AS busy
      FROM tickets k JOIN ticket_types t ON t.id = k.ticket_type_id
      WHERE k.order_id = ${orderId} ORDER BY t.sort, k.created_at, k.code`,
    q<UpgradeTarget>`
      SELECT id, name, price, GREATEST(0, quantity - reserved)::int AS available
      FROM ticket_types WHERE event_id = ${ev.id} AND on_sale ORDER BY price, sort`,
  ]);
  const cheapest = Math.min(...tickets.filter((t) => !t.busy).map((t) => t.price));
  const targets = types.filter((t) => t.price > cheapest && t.available > 0);
  return targets.length ? { tickets, targets } : none;
}

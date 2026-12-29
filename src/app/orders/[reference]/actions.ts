"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { q } from "@/lib/db";
import { bookingFee } from "@/lib/config";
import { normalisePhone } from "@/lib/format";
import { collect } from "@/lib/lipila";
import { callbackUrl, expireStaleOrders, markFailed, newReference, reserve } from "@/lib/orders";
import { upgradeOptions } from "@/lib/upgrades";
import { currentUser } from "@/lib/auth";

export type UpgradeState = { error?: string };

const schema = z.object({
  reference: z.string().regex(/^ZT[A-Z0-9]{10}$/),
  targetId: z.uuid(),
  phone: z.string().trim().min(9, "Please enter your mobile money number"),
  tickets: z.array(z.string().regex(/^[A-Z0-9]{6,20}$/)).min(1, "Choose at least one ticket to upgrade.").max(10),
});

/**
 * Upgrade tickets of a paid order to a dearer type. Knowing the order reference is the permission,
 * the same as viewing the tickets. The buyer pays the price difference plus the booking fee;
 * the tickets move once the payment is confirmed (see applyUpgrade).
 */
export async function createUpgrade(_prev: UpgradeState, form: FormData): Promise<UpgradeState> {
  const parsed = schema.safeParse({
    reference: form.get("reference"),
    targetId: form.get("targetId"),
    phone: form.get("phone"),
    tickets: form.getAll("ticket").map(String),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check your choice and try again." };
  const { reference, targetId } = parsed.data;

  const phone = normalisePhone(parsed.data.phone);
  if (!phone) return { error: "Please enter a valid Zambian mobile number, for example 097 123 4567." };

  const parent = (await q<{ id: string; event_id: string; buyer_name: string; buyer_email: string | null; user_id: string | null; title: string }>`
    SELECT o.id, o.event_id, o.buyer_name, o.buyer_email, o.user_id, e.title
    FROM orders o JOIN events e ON e.id = o.event_id
    WHERE o.reference = ${reference} AND o.status = 'paid' AND o.kind = 'purchase'`)[0];
  if (!parent) return { error: "This order can't be upgraded." };

  await expireStaleOrders();
  const { tickets, targets } = await upgradeOptions(parent.id);
  const target = targets.find((t) => t.id === targetId);
  if (!target) return { error: "Upgrades for this event are closed or sold out." };

  const wanted = new Set(parsed.data.tickets);
  const chosen = tickets.filter((t) => wanted.has(t.code) && !t.busy && t.price < target.price);
  if (chosen.length !== wanted.size) {
    return { error: "Some of those tickets can't be upgraded any more. Refresh the page and try again." };
  }
  if (chosen.length > target.available) {
    return { error: `Only ${target.available} ${target.name} ${target.available === 1 ? "ticket is" : "tickets are"} left. Choose fewer tickets.` };
  }

  if (!(await reserve([{ ticketTypeId: target.id, qty: chosen.length }]))) {
    return { error: `Sorry, ${target.name} just sold out.` };
  }

  const subtotal = chosen.reduce((a, t) => a + (target.price - t.price), 0);
  const fee = bookingFee(subtotal);
  const total = subtotal + fee;
  const upgradeRef = newReference();
  const user = await currentUser().catch(() => null);

  const order = (await q<{ id: string }>`
    INSERT INTO orders (event_id, reference, buyer_name, buyer_phone, buyer_email, subtotal, fee, total, user_id, kind, parent_order_id)
    VALUES (${parent.event_id}, ${upgradeRef}, ${parent.buyer_name}, ${phone}, ${parent.buyer_email}, ${subtotal}, ${fee}, ${total},
            ${user?.id ?? parent.user_id}, 'upgrade', ${parent.id})
    RETURNING id`)[0];
  await q`
    INSERT INTO order_items (order_id, ticket_type_id, qty, unit_price)
    VALUES (${order.id}, ${target.id}, ${chosen.length}, ${Math.round(subtotal / chosen.length)})`;
  await q`
    INSERT INTO upgrade_items (order_id, ticket_id, from_type_id, to_type_id, price_diff)
    SELECT ${order.id}::uuid, x.ticket::uuid, x.from_type::uuid, ${target.id}::uuid, x.diff
    FROM unnest(${chosen.map((t) => t.id)}::text[], ${chosen.map((t) => t.typeId)}::text[], ${chosen.map((t) => target.price - t.price)}::int[])
      AS x(ticket, from_type, diff)`;

  let failed: string | null = null;
  try {
    const r = await collect({
      referenceId: upgradeRef,
      amount: total,
      phone,
      narration: `ZedTix ${target.name} upgrade ${parent.title}`,
      email: parent.buyer_email,
      callbackUrl: callbackUrl(),
    });
    if (!r.ok) failed = r.data.message || "The payment could not be started.";
  } catch (err) {
    console.error("[lipila] upgrade collect failed", err);
    failed = "We couldn't reach the payment service.";
  }
  if (failed) {
    await markFailed(upgradeRef, failed);
    return { error: `${failed} Please check the number and try again.` };
  }

  redirect(`/orders/${upgradeRef}`);
}

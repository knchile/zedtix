export type EventStatus = "draft" | "pending" | "published" | "rejected";

const meta: Record<EventStatus, { label: string; badge: string }> = {
  draft: { label: "Draft", badge: "bg-zinc-100 text-zinc-700" },
  pending: { label: "In review", badge: "bg-amber-100 text-amber-800" },
  published: { label: "On sale", badge: "bg-green-100 text-green-800" },
  rejected: { label: "Not approved", badge: "bg-red-100 text-red-800" },
};

export function statusMeta(status: string) {
  return meta[status as EventStatus] ?? meta.draft;
}

export function StatusBadge({ status }: { status: string }) {
  const m = statusMeta(status);
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${m.badge}`}>{m.label}</span>;
}

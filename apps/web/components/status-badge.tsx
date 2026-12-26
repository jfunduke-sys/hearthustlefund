export function StatusBadge({
  status,
}: {
  status: string;
}) {
  const key = status.trim().toLowerCase();
  const styles =
    key === "active"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : key === "open"
        ? "bg-sky-50 text-sky-800 border-sky-200"
        : key === "closed"
          ? "bg-slate-100 text-slate-600 border-slate-200"
          : "bg-amber-50 text-amber-800 border-amber-200";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold capitalize ${styles}`}
    >
      {status}
    </span>
  );
}

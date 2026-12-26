"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import type { PastArchiveRow } from "@/lib/past-archive";

function dateInRange(
  date: string,
  startDate: string | null,
  endDate: string | null,
  dateKeys: string[]
): boolean {
  if (dateKeys.includes(date)) return true;
  if (startDate && endDate) return date >= startDate && date <= endDate;
  return false;
}

export default function PastArchiveClient({
  rows,
  emptyText,
  nameHeader,
}: {
  rows: PastArchiveRow[];
  emptyText: string;
  nameHeader: string;
}) {
  const [query, setQuery] = useState("");
  const [team, setTeam] = useState("");
  const [date, setDate] = useState("");
  const [coOrganizer, setCoOrganizer] = useState("");

  const teamOptions = useMemo(
    () =>
      Array.from(
        new Set(rows.map((r) => r.teamActivity).filter((v) => v && v !== "—"))
      ).sort((a, b) => a.localeCompare(b)),
    [rows]
  );
  const coOrganizerOptions = useMemo(
    () =>
      Array.from(new Set(rows.flatMap((r) => r.coOrganizers))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [rows]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (team && row.teamActivity !== team) return false;
      if (coOrganizer && !row.coOrganizers.includes(coOrganizer)) return false;
      if (date && !dateInRange(date, row.startDate, row.endDate, row.dateKeys)) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        row.name,
        row.teamActivity,
        row.dateLabel,
        ...row.dateKeys,
        ...row.coOrganizers,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rows, query, team, date, coOrganizer]);

  return (
    <section className="rounded-xl border bg-white p-5">
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Search
          </span>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, team/activity, date, or co-organizer"
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Team / club / activity
          </span>
          <select
            className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
            value={team}
            onChange={(e) => setTeam(e.target.value)}
          >
            <option value="">All</option>
            {teamOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Date
          </span>
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Co-organizer
          </span>
          <select
            className="flex h-10 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm"
            value={coOrganizer}
            onChange={(e) => setCoOrganizer(e.target.value)}
          >
            <option value="">All</option>
            {coOrganizerOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-xs uppercase text-slate-500">
            <tr>
              <th className="px-2 py-2">{nameHeader}</th>
              <th className="px-2 py-2">Team / activity</th>
              <th className="px-2 py-2">Date</th>
              <th className="px-2 py-2">Co-organizers</th>
              <th className="px-2 py-2">Records</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-2 py-6 text-slate-500">
                  {rows.length === 0 ? emptyText : "No matches for that search."}
                </td>
              </tr>
            ) : (
              filtered.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="px-2 py-3 font-medium text-hh-dark">
                    {row.name}
                  </td>
                  <td className="px-2 py-3 text-slate-600">{row.teamActivity}</td>
                  <td className="px-2 py-3 text-xs text-slate-600">
                    {row.dateLabel}
                  </td>
                  <td className="px-2 py-3 text-xs text-slate-600">
                    {row.coOrganizers.length > 0
                      ? row.coOrganizers.join(", ")
                      : "—"}
                  </td>
                  <td className="px-2 py-3">
                    <a
                      className="font-medium text-hh-primary underline"
                      href={row.csvHref}
                    >
                      Download CSV
                    </a>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

import { TICKET_CHOICE_AT_CHECKOUT } from "@heart-and-hustle/shared";

/** Equal-weight preview of both ticket prices before checkout. */
export function TicketPriceOptions({ single, double }: { single: number; double: number }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-hh-dark">Ticket prices</p>
      <dl className="grid grid-cols-2 gap-3">
        {(
          [
            ["Single", "1 person", single],
            ["Double", "2 people", double],
          ] as const
        ).map(([label, people, price]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <dt className="text-sm font-semibold text-hh-dark">
              {label} <span className="font-normal text-slate-500">· {people}</span>
            </dt>
            <dd className="mt-0.5 text-lg font-bold tabular-nums text-hh-dark">${price.toFixed(2)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-slate-600">{TICKET_CHOICE_AT_CHECKOUT}</p>
    </div>
  );
}

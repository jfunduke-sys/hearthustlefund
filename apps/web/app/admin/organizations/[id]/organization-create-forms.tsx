"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adminCreatePaymentCampaign } from "@/app/actions/admin-payment-ops";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { adminCreateFundraiserSignInvite } from "@/app/actions/admin-fundraiser-sign";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export type OrgCreatePrefill = {
  paymentAccountId: string;
  schoolName: string;
  schoolDistrict: string;
  schoolStreet: string;
  schoolCity: string;
  schoolState: string;
  schoolZip: string;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  adminPhone: string;
};

export default function OrganizationCreateForms({
  prefill,
  invites,
}: {
  prefill: OrgCreatePrefill;
  invites: {
    id: string;
    sport_club_activity: string;
    admin_email: string;
    status: string;
    created_at: string;
  }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [payTitle, setPayTitle] = useState("");
  const [payActivity, setPayActivity] = useState("");
  const [payAmount, setPayAmount] = useState("");

  const [eventTitle, setEventTitle] = useState("");
  const [eventActivity, setEventActivity] = useState("");
  const [eventAmount, setEventAmount] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventStart, setEventStart] = useState("");
  const [eventFinish, setEventFinish] = useState("");
  const [freeEvent, setFreeEvent] = useState(false);

  const [activity, setActivity] = useState("");
  const [firstName, setFirstName] = useState(prefill.adminFirstName);
  const [lastName, setLastName] = useState(prefill.adminLastName);
  const [email, setEmail] = useState(prefill.adminEmail);
  const [phone, setPhone] = useState(prefill.adminPhone);
  const [athletes, setAthletes] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [street, setStreet] = useState(prefill.schoolStreet);
  const [city, setCity] = useState(prefill.schoolCity);
  const [state, setState] = useState(prefill.schoolState || "IL");
  const [zip, setZip] = useState(prefill.schoolZip);
  const [district, setDistrict] = useState(prefill.schoolDistrict);
  const [notes, setNotes] = useState("");
  const [signUrl, setSignUrl] = useState<string | null>(null);

  function run(fn: () => Promise<string>) {
    setErr(null);
    setMsg(null);
    start(async () => {
      try {
        setMsg(await fn());
        router.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Failed");
      }
    });
  }

  return (
    <div id="create" className="space-y-6">
      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {msg ? <p className="text-sm text-emerald-700">{msg}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Create payment campaign</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label>Campaign name</Label>
            <Input className="mt-1" value={payTitle} onChange={(e) => setPayTitle(e.target.value)} />
          </div>
          <div>
            <Label>Team / club / activity</Label>
            <Input className="mt-1" value={payActivity} onChange={(e) => setPayActivity(e.target.value)} />
          </div>
          <div>
            <Label>Amount due</Label>
            <Input className="mt-1" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
            <p className="mt-1 text-xs text-slate-500">
              Minimum ${MIN_DONATION_DOLLARS.toFixed(2)}
            </p>
          </div>
          <div className="sm:col-span-3">
            <Button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await adminCreatePaymentCampaign({
                    paymentAccountId: prefill.paymentAccountId,
                    title: payTitle,
                    activityName: payActivity,
                    amountDue: Number(payAmount),
                    kind: "payment",
                  });
                  setPayTitle("");
                  setPayAmount("");
                  return "Payment campaign created.";
                })
              }
            >
              Create payment campaign
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create event</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label>Event name</Label>
            <Input className="mt-1" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} />
          </div>
          <div>
            <Label>Team / club / activity</Label>
            <Input className="mt-1" value={eventActivity} onChange={(e) => setEventActivity(e.target.value)} />
          </div>
          <div>
            <Label>Event date</Label>
            <Input className="mt-1" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          </div>
          <div>
            <Label>Start time (optional)</Label>
            <Input className="mt-1" type="time" value={eventStart} onChange={(e) => setEventStart(e.target.value)} />
          </div>
          <div>
            <Label>Finish time (optional)</Label>
            <Input className="mt-1" type="time" value={eventFinish} onChange={(e) => setEventFinish(e.target.value)} />
          </div>
          <div>
            <Label>Ticket price</Label>
            <Input
              className="mt-1"
              value={freeEvent ? "0" : eventAmount}
              disabled={freeEvent}
              onChange={(e) => setEventAmount(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm sm:col-span-3">
            <input
              type="checkbox"
              checked={freeEvent}
              onChange={(e) => setFreeEvent(e.target.checked)}
            />
            Free event
          </label>
          <div className="sm:col-span-3">
            <Button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  await adminCreatePaymentCampaign({
                    paymentAccountId: prefill.paymentAccountId,
                    title: eventTitle,
                    activityName: eventActivity,
                    amountDue: freeEvent ? 0 : Number(eventAmount),
                    kind: "event",
                    freeEvent,
                    eventDate,
                    eventStartTime: eventStart || null,
                    eventFinishTime: eventFinish || null,
                  });
                  setEventTitle("");
                  return "Event created.";
                })
              }
            >
              Create event
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create fundraiser</CardTitle>
          <p className="text-sm text-slate-600">
            SuperAdmin can start the fundraiser, but the organizer must e-sign
            the Fundraiser Agreement. After they sign, the request appears in
            Open Fundraiser Requests for approval.
          </p>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Sport / club / activity</Label>
            <Input className="mt-1" value={activity} onChange={(e) => setActivity(e.target.value)} />
          </div>
          <div>
            <Label>District / organization</Label>
            <Input className="mt-1" value={district} onChange={(e) => setDistrict(e.target.value)} />
          </div>
          <div>
            <Label>Organizer first name</Label>
            <Input className="mt-1" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </div>
          <div>
            <Label>Organizer last name</Label>
            <Input className="mt-1" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <div>
            <Label>Organizer email</Label>
            <Input className="mt-1" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label>Organizer phone</Label>
            <Input className="mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <Label>Street</Label>
            <Input className="mt-1" value={street} onChange={(e) => setStreet(e.target.value)} />
          </div>
          <div>
            <Label>City</Label>
            <Input className="mt-1" value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div>
            <Label>State</Label>
            <Input className="mt-1" value={state} onChange={(e) => setState(e.target.value)} />
          </div>
          <div>
            <Label>ZIP</Label>
            <Input className="mt-1" value={zip} onChange={(e) => setZip(e.target.value)} />
          </div>
          <div>
            <Label>Estimated participants</Label>
            <Input className="mt-1" value={athletes} onChange={(e) => setAthletes(e.target.value)} />
          </div>
          <div>
            <Label>Estimated goal</Label>
            <Input className="mt-1" value={goal} onChange={(e) => setGoal(e.target.value)} />
          </div>
          <div>
            <Label>Start date</Label>
            <Input className="mt-1" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div>
            <Label>End date</Label>
            <Input className="mt-1" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label>Notes</Label>
            <Textarea className="mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Button
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const res = await adminCreateFundraiserSignInvite({
                    paymentAccountId: prefill.paymentAccountId,
                    schoolName: prefill.schoolName,
                    schoolDistrict: district,
                    schoolStreet: street,
                    schoolCity: city,
                    schoolState: state,
                    schoolZip: zip,
                    sportClubActivity: activity,
                    adminFirstName: firstName,
                    adminLastName: lastName,
                    adminEmail: email,
                    adminPhone: phone,
                    estimatedAthletes: Number(athletes),
                    estimatedGoal: Number(goal),
                    wantsCampaignGroups: false,
                    startDate,
                    endDate,
                    notes,
                  });
                  setSignUrl(res.signUrl);
                  return res.emailSent
                    ? "Sign link emailed to the organizer."
                    : `Sign link created. Email was not sent${res.emailError ? `: ${res.emailError}` : "."}`;
                })
              }
            >
              Email organizer to e-sign
            </Button>
            {signUrl ? (
              <p className="mt-2 break-all text-xs text-slate-600">{signUrl}</p>
            ) : null}
          </div>
          {invites.length > 0 ? (
            <ul className="sm:col-span-2 divide-y rounded-md border text-sm">
              {invites.map((invite) => (
                <li key={invite.id} className="flex justify-between px-3 py-2">
                  <span>
                    {invite.sport_club_activity} · {invite.admin_email}
                  </span>
                  <span className="capitalize text-slate-500">{invite.status}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

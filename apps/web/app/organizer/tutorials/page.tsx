import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const sections = [
  { id: "start", label: "Start here" },
  { id: "dashboard", label: "Organizer Dashboard" },
  { id: "payments", label: "Payment Campaigns" },
  { id: "single-links", label: "Single payment links" },
  { id: "events", label: "Events" },
  { id: "check-in", label: "Door check-in" },
  { id: "comp", label: "Comp tickets" },
  { id: "light-show", label: "Light show" },
  { id: "fundraisers", label: "Fundraisers" },
  { id: "payouts", label: "Payouts" },
  { id: "co-organizers", label: "Co-organizers" },
  { id: "app", label: "Participant app" },
  { id: "status", label: "Status meanings" },
];

export default async function OrganizerTutorialsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/organizer/tutorials");

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-hh-dark text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
              Organizer help
            </p>
            <h1 className="text-2xl font-extrabold">Tutorials</h1>
            <p className="mt-1 text-sm text-white/80">
              Step-by-step instructions for payment campaigns, events,
              fundraisers, payouts, check-in, and the light show.
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-8 px-4 py-8 lg:grid-cols-[220px_1fr]">
        <nav className="h-fit rounded-xl border bg-white p-4 lg:sticky lg:top-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            On this page
          </p>
          <ul className="mt-3 space-y-2 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="text-hh-primary underline-offset-2 hover:underline"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-8">
          <section id="start" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">Start here</h2>
            <p className="mt-2 text-sm text-slate-700">
              Heart &amp; Hustle keeps three kinds of money and activity
              separate. Use the matching section so families, athletes, and
              your books stay clear.
            </p>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-700">
              <li>
                <strong>Payment Campaigns</strong> collect dues, fees, trip
                payments, and other program payments. This is not fundraising.
              </li>
              <li>
                <strong>Events</strong> sell tickets or run a free event, then
                scan admit codes at the door.
              </li>
              <li>
                <strong>Fundraisers</strong> collect charitable donations after
                Heart &amp; Hustle approves the request and issues an HH code.
              </li>
            </ul>
            <p className="mt-3 text-sm text-slate-700">
              Organizers create and manage these on the website. Participants
              can pay, join, and keep tickets in the Heart &amp; Hustle app.
            </p>
          </section>

          <section id="dashboard" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Organizer Dashboard
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>Sign in and open the Organizer Dashboard.</li>
              <li>
                Use the menu at the top of the page to jump to Organizer Home,
                Events, Payment Campaigns, or Fundraisers. Back returns you to
                the page you were just on.
              </li>
              <li>
                You will see Payment Campaigns, Events, and Fundraisers, each
                with a status badge.
              </li>
              <li>
                If a closed campaign, event, or fundraiser still has money
                waiting, the dashboard shows a Payout needed banner. Open that
                item and choose Get Payout.
              </li>
              <li>
                Click a name to open that campaign or event management page.
              </li>
              <li>
                Closed and paid-out items leave the dashboard. Find them later
                in Account under Past Payment Campaigns, Past Events, or Past
                Fundraisers.
              </li>
              <li>
                To start something new, use Create New Payment Campaign, Create
                New Event, or Create New Fundraiser next to that section.
              </li>
              <li>
                Account holds logo, payouts, past payment campaigns, past
                events, past fundraisers, payment-account setup, fundraiser
                requests, and these tutorials.
              </li>
            </ol>
          </section>

          <section id="payments" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Payment Campaigns
            </h2>
            <p className="mt-2 text-sm text-slate-700">
              Use a payment campaign when several people owe the same amount,
              such as team dues or a field trip.
            </p>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                On the dashboard, click Create New Payment Campaign. Or open
                Payment Campaigns from Account, then Create New Payment
                Campaign.
              </li>
              <li>
                Enter the campaign name and the amount due per participant.
                Payment campaigns must be at least $5.00 per participant.
              </li>
              <li>
                Optional settings are under More options: team or activity name,
                description, start date, end date, and co-organizer emails.
              </li>
              <li>Click Create Payment Campaign.</li>
              <li>
                The next page opens on Share this campaign. Copy the Participant
                Join Link or show the QR code and send it to families. Each
                person gets a personal pay link for the preset amount.
              </li>
              <li>
                Optional: upload a Campaign Logo in Edit Payment Campaign. PNG, JPG,
                or WebP up to 25 MB.
              </li>
              <li>
                To change the name, amount, or dates later, click Edit Payment
                Campaign at the top of the campaign page, then Save Changes.
              </li>
              <li>
                Watch who has paid on the campaign page. The participant name
                is saved when they join. Payer name is prefilled with that
                participant name and can be changed if a parent or guardian
                is paying. Search those lists by first or last name. Download
                CSV if you need a spreadsheet.
              </li>
              <li>
                When collection is finished, click Close Campaign. Closed
                campaigns stop accepting new payments. You can Reopen if you
                closed it too soon. If the end date has passed, update the end
                date before reopening.
              </li>
              <li>
                Close the campaign first. If a closed campaign still has money
                waiting, it stays on the dashboard with Payout needed. Open it
                and choose Get Payout.
              </li>
              <li>
                After it is closed and paid out, it moves to Account → Past
                Payment Campaigns. Search that list by name, team/activity,
                date, or co-organizer. It only has a CSV download.
              </li>
            </ol>
            <p className="mt-3 text-sm text-slate-700">
              Optional start and end dates use Central Time. A start date opens
              at 12:01am Central. An end date stays open through 11:59pm
              Central, then the campaign closes. Status is Open or Closed.
            </p>
          </section>

          <section id="single-links" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Single payment links
            </h2>
            <p className="mt-2 text-sm text-slate-700">
              Use a single payment link for one payer and a custom amount. This
              is not a multi-participant campaign.
            </p>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>Open Payment Campaigns from the dashboard or Account menu.</li>
              <li>Scroll to Create a Single Payment Link.</li>
              <li>Enter a title and amount, and add a payer name if you want. This is for one payer and a custom amount. Use a payment campaign when several people owe the same amount.</li>
              <li>Check the sales-tax acknowledgment, then Create Pay Link.</li>
              <li>Copy the link, open it, or print the flyer / QR code.</li>
              <li>Cancel an unpaid link from the Single Payment Links list if you no longer need it.</li>
            </ol>
          </section>

          <section id="events" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">Events</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>On the dashboard, click Create New Event.</li>
              <li>
                Enter the event name, ticket price, ticket limit if you want
                one, and the required event date. Turn on Free Event if guests
                should get an admit code without paying.
              </li>
              <li>
                For free events, choose Require verified email. It starts on
                when you set a ticket limit and off otherwise. When it is on,
                only people with a verified email can receive a ticket. Guests
                confirm a code sent to their email. One verified email gets
                one ticket, so ask them to register before they arrive. Add
                walk-ins without email access as comp tickets. When it is off,
                guests get a ticket right away and confirm an email only if
                they save it to an account. A code expires after 10 minutes.
                Ask guests to check spam. If the email already has an account,
                they must sign in.
              </li>
              <li>
                Family tickets depend on the event. A parent can buy two paid
                tickets, or one double ticket, with the same receipt email.
                If Require verified email is on for a free event, two children
                need two emails. Each Free Student Pass needs that
                student&apos;s own verified email and account. One student
                account can claim only one student pass.
              </li>
              <li>
                More options stays open so you can add double tickets, Free
                Student Pass, start time, finish time, flashlight show,
                description, team name, and co-organizer emails. You can
                change these later with Edit Event.
              </li>
              <li>
                Optional for paid events: turn on Allow double ticket purchases
                and enter the full price for the pair. Buyers see both prices
                when they enter the code, then choose Single or Double at
                checkout. Guest details stay with that ticket if the payment
                link is shared. Each person gets their own pass. Review guests from
                another school under Pending Guest Approvals on the event
                page.
              </li>
              <li>
                Optional with double tickets: add an Approval memo, such as
                instructions for a permission slip or a link to a form. Buyers
                bringing a guest from another school see it on their ticket
                and in their receipt email. It disappears from the ticket once
                you approve or decline the guest.
              </li>
              <li>
                Optional for paid events: turn on Free Student Pass to let
                students in free. Open the Free Student Pass section on the event
                page to share the private code, link, or QR code. Each student
                confirms their email with a code once and needs an account. Staff check each student&apos;s ID and confirm
                before check-in.
              </li>
              <li>
                Click Create Event. The next page opens on Event controls and
                Share this event. Copy the Ticket Join Link or show the QR
                code. Ticket sales start when you share the code. There is no
                separate sales start or end date.
              </li>
              <li>
                To change settings later, click Edit Event, then Save Changes.
              </li>
              <li>
                Optional: upload an Event Logo in Edit Event. PNG, JPG, or WebP up
                to 25 MB.
                AI-created event images are accepted.
              </li>
              <li>
                Paid guests pay, then receive an admit code. Free-event guests
                receive an admit code when they join. If verified email is off,
                website email is optional and the ticket is not emailed.
              </li>
              <li>
                Every paid ticket requires an email at checkout. If that name
                and email already bought a ticket for this event, checkout
                shows a warning and tells the buyer to look in email for the
                ticket. The purchase can still continue. The earlier admit
                code is not shown. Payer name is prefilled with the participant
                name and can be changed if a parent or guardian is paying.
                Share Payment Link is under the total. The buyer gets a ticket
                receipt with the admit code and a link. After paying, they can create a free account to keep
                the ticket in My Events on the website or in the app. If a
                buyer loses their ticket, click Resend ticket or have door
                staff look them up by name or email.
              </li>
              <li>
                Open Ticket Holders to see everyone with a purchased, free, or
                comp ticket. Checked In lists guests already admitted at the
                door.
              </li>
              <li>
                Sales and joining stop when the event is Closed. Click End
                Event to close it yourself, or it closes after the finish time.
                If you leave finish time blank, it stays Active through 11:59pm
                Central on the event date, then closes. To reopen after that,
                update the event date or finish time first.
              </li>
              <li>
                Once an event is Closed, unused guest tickets show as Expired
                and their QR codes are hidden. Wait to click End Event until
                everyone has arrived.
              </li>
              <li>
                Copy QR Code copies the ticket QR or the light show QR. You do
                not need to download the image.
              </li>
              <li>
                End the event first. If a closed event still has ticket money
                waiting, it stays on the dashboard with Payout needed. After
                payout, it moves to
                Account → Past Events. Search that list by name, team/activity,
                event date, or co-organizer. It only has a CSV download.
              </li>
            </ol>
            <p className="mt-3 text-sm text-slate-700">
              Event status uses Central Time:
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              <li>
                <strong>Open</strong> — before the event date, or on the event
                date before the optional start time. Tickets can still be sold.
              </li>
              <li>
                <strong>Active</strong> — on the event date, from the start
                time or midnight through the finish time or 11:59pm Central.
              </li>
              <li>
                <strong>Closed</strong> — after the finish time, after the
                event date, or after you close the event.
              </li>
            </ul>
          </section>

          <section id="check-in" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Door check-in
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>Open the event, then click Door check-in in Event controls.</li>
              <li>Enter the entrance name and scanner name.</li>
              <li>
                Use a laptop, MacBook, iPad, tablet, or phone. Tap Use Camera
                if you are scanning with the device camera, or type / scan the
                admit code.
              </li>
              <li>
                A valid unused ticket checks the guest in on the event date,
                including before the start time. Scanning on an earlier day
                shows Do Not Admit and does not use the ticket. A used,
                refunded, or unknown code also shows Do Not Admit.
              </li>
              <li>
                A Free Student Pass stops and asks staff to check the student
                ID. Confirm check-in only if the ID matches the name on the
                pass.
              </li>
              <li>
                A guest from another school on a double ticket stays blocked
                until you approve that guest under Pending Guest Approvals on
                the event page. Until then, the door shows Do Not Admit.
              </li>
              <li>
                After a valid scan, the ticket moves to Checked In in My
                Events and is marked Used. The guest ticket page and the My
                Events admit pass in the app can show a Join the flashlight
                show link if the light show is on.
              </li>
              <li>
                Invite co-organizers if more than one entrance needs a scanner.
              </li>
            </ol>
          </section>

          <section id="comp" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">Comp tickets</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>Open the event management page, then open Comp Tickets.</li>
              <li>
                In Comp Tickets, enter a guest name and email, or paste a list.
              </li>
              <li>
                Each guest receives a complimentary admit code by email. They
                do not pay and do not need an account. The email has a Save to
                my account button if they want the ticket in My Events.
              </li>
              <li>You can resend or revoke a comp ticket from the same list.</li>
            </ol>
          </section>

          <section id="light-show" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">Light show</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                Turn on Flashlight show when you create the event, or open the
                event later and turn the toggle on.
              </li>
              <li>
                Guests who already have tickets can use the Join the flashlight
                show link on the ticket, including the admit pass they open in
                My Events in the app. After check-in, that link is also on the
                confirmation page.
              </li>
              <li>
                Guests must agree to the flashing-light warning before they
                join. Your organization is responsible for the light show,
                including warnings, announcements, and any issues related to
                flashing lights, as stated in the Organization Agreement.
              </li>
              <li>
                Before the show, the announcer should read: “Before we get
                started, a quick safety announcement: This light show features
                flashing lights and rapid changes in lighting. Anyone with
                photosensitive epilepsy or sensitivity to flashing lights
                should avoid viewing this portion of the show. Please move to a
                safe viewing area before we begin. Thank you, and enjoy the
                show!”
              </li>
              <li>
                Click Open Show Controls on the event page. Use Copy QR Code if you want to copy
                the light show QR. Choose Hold On, Slow Blink, Medium Blink,
                Quick Blink, Beat Flash, Heartbeat, or Blackout / Stop.
              </li>
              <li>
                One Start / Stop button runs the show. Use it again to stop.
                You can run more than one show during the event on the same
                guest link. The controls show about how many phones have
                joined.
              </li>
              <li>
                Guests should keep the show page open. If a phone pauses its
                flashlight, the guest taps Turn flashlight back on.
              </li>
              <li>
                The light show turns off when the event closes or passes its
                end time. If you reopen the event, your previous on or off
                setting comes back. If your event may run late, set a later
                finish time so the show is not cut off.
              </li>
            </ol>
            <h3 className="mt-4 font-semibold text-hh-dark">Beat Flash</h3>
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                Best practice: play the music and run Beat Flash on the same
                laptop or MacBook, using Chrome.
              </li>
              <li>
                Choose Computer audio, turn the listener on, and share the
                music tab with Share tab audio, or share the screen with Share
                system audio.
              </li>
              <li>
                Leave the light show page open. You can switch to the music
                tab. Do not stop sharing.
              </li>
              <li>Tap Start, wait 3 seconds, then start the music.</li>
              <li>
                Beat Flash usually finds the song within a couple of seconds.
                The first few beats may still be off while it locks.
              </li>
              <li>
                If you are on Safari, an iPad, or a phone, use Microphone
                instead. Only one organizer device can have the beat microphone
                on.
              </li>
            </ol>
          </section>

          <section id="fundraisers" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">Fundraisers</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                If you do not have an approved HH code yet, open Account and
                choose Request a Fundraiser. Heart &amp; Hustle reviews the
                request.
              </li>
              <li>
                After approval, click Create New Fundraiser on the dashboard
                and enter the HH code. Dashes and capitalization are optional.
              </li>
              <li>
                Enter the school name, team name, and number of participants.
                Each participant gets their own donation link.
              </li>
              <li>
                Choose Team Goal Amount if the group only needs a grand total.
                Choose Per Participant Goal if each student must raise a set
                amount. The other number is calculated for you.
              </li>
              <li>
                Enter the start date and end date. Add a donor page message or
                logo if you want. Then create the fundraiser.
              </li>
              <li>
                Share the team join code so students can join. After they join,
                each student shares their own donation link. Participants send
                texts from their own phones.
              </li>
              <li>
                Open the fundraiser from the dashboard to see donations and
                manage the campaign. Fundraising stays separate from payment
                campaigns and events.
              </li>
              <li>
                Optional 5% Support, when offered, applies only to fundraising.
              </li>
              <li>
                After the end date, if money is still waiting, the fundraiser
                stays on the dashboard with Payout needed. Open the fundraiser
                dashboard and choose Get Payout. If you want bank transfer,
                click Set up Stripe and finish the Stripe bank setup.
              </li>
              <li>
                After it is closed and paid out, it moves to Account → Past
                Fundraisers. Search that list by name, team/club, or date. It
                only has a CSV download.
              </li>
              <li>
                Participants send fundraising texts and follow-up reminders
                from their own phones. Heart &amp; Hustle does not send
                automated reminder texts, so plan your own check-ins with
                participants during the campaign.
              </li>
            </ol>
          </section>

          <section id="payouts" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">Payouts</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                Close the payment campaign or end the event first. Payout is
                available after it is closed. Fundraiser payout is available
                after the end date.
              </li>
              <li>
                Closed campaigns, events, and fundraisers that still have money
                are marked Payout needed on the Organizer Dashboard.
              </li>
              <li>
                Open the closed payment campaign or event. You can also start
                from the Payout needed banner.
              </li>
              <li>Click Get Payout.</li>
              <li>
                Choose Request check if you want a mailed check. Check payouts
                work without Stripe setup.
              </li>
              <li>
                For bank transfer, click Set up Stripe if bank transfer is not
                ready yet. Stripe opens so you can connect the organization
                bank account. Finish that setup, then return to Heart &amp;
                Hustle.
              </li>
              <li>
                After Stripe setup is complete, click Get Payout again and
                choose Send to bank.
              </li>
              <li>
                You can also start bank setup from Account → Payouts with Set
                up bank transfer.
              </li>
              <li>
                Each campaign or event pays out its own current net only. It
                does not take money from other campaigns, and it does not pay
                out fundraising.
              </li>
              <li>
                Fundraiser payouts stay on the fundraiser dashboard. Use Get
                Payout there, and Set up Stripe if you want bank transfer.
              </li>
            </ol>
          </section>

          <section id="co-organizers" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Co-organizers
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                Add co-organizer emails when you create a campaign or event, or
                invite them later from the Organizers section on the management
                page.
              </li>
              <li>
                Each invite is for that campaign or event only. Co-organizers
                can view payments, share links, and help with check-in.
              </li>
              <li>
                Only the account admin can create campaigns, edit settings,
                close or reopen, request payouts, or set up bank transfer.
              </li>
            </ol>
          </section>

          <section id="app" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Participant app
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
              <li>
                Participants download the Heart &amp; Hustle app from the App
                Store or Google Play.
              </li>
              <li>
                After they sign in, Home shows Scan / Enter Code, My Events, My
                Payments, and My Fundraisers. They can join a new campaign from
                Scan / Enter Code without leaving the account. Free-event
                tickets appear in My Events after they join. Paid tickets open
                the pay page, then show in My Events after payment. If someone
                joined on the website with the same email, the app asks them to
                verify that email once before adding the record.
              </li>
              <li>
                My Events lists each ticket by event title, date, and time,
                with a small status such as Paid, Unpaid, Ready, or Used. Guests
                tap a ticket to open it and see the admit code, and tap it
                again to close it. Ready tickets appear first, then Checked In tickets, then Past &amp;
                Inactive Tickets for events that have closed.
              </li>
              <li>
                Tickets, payments, and fundraising stay in one place in the
                app. Send Messages and Teams stay inside each fundraiser. When
                the light show is on, opening the admit pass in My Events shows
                Join the flashlight show. Closed items stay in the participant app
                for 10 days, then drop off. Organizer records and CSV downloads
                stay on the website. Organizer setup and management stay on the
                website.
              </li>
            </ol>
          </section>

          <section id="status" className="rounded-xl border bg-white p-5">
            <h2 className="text-lg font-semibold text-hh-dark">
              Status meanings
            </h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-700">
              <li>
                <strong>Payment campaign Open</strong> — accepting payments,
                unless an optional start date has not arrived.
              </li>
              <li>
                <strong>Payment campaign Closed</strong> — no new payments.
              </li>
              <li>
                <strong>Event Open</strong> — before the event, tickets can
                still be sold.
              </li>
              <li>
                <strong>Event Active</strong> — the event is happening.
              </li>
              <li>
                <strong>Event Closed</strong> — joining and ticket sales have
                stopped.
              </li>
            </ul>
            <p className="mt-3 text-sm text-slate-700">
              Dates and times use Central Time (America/Chicago).
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}

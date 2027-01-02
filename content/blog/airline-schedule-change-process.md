---
title: "Airline schedule change process: the daily queue routine for agencies and OTAs"
seo_title: "Airline schedule changes: a daily process for agents"
description: "How agency and OTA desks handle airline schedule changes daily: triage by risk, match ticket to PNR, tell travellers first, apply the refund test."
category: "Travel operations"
image: "airline-schedule-change-process.webp"
imageAlt: "A servicing agent on the phone checks a clipboard against her screens at a desk with a world map behind her"
order: 31
date: "2026-12-11"
regulation: true
lead_magnet:
  title: "Schedule change queue checklist: from alert to closed booking"
  type: "checklist"
  items:
    - "Triage by risk: cancelled flights with nothing booked, broken connections, departures moved earlier, other major changes, minor later departures, repeat alerts."
    - "Within each group, work the nearest departure first."
    - "Display the ticket and compare every coupon with the itinerary in the PNR."
    - "Check every connection on the new timings, not only the flight that moved."
    - "Note the airline's reissue-by point: the date in American's SSR ADTK message, or 72 hours after the change for a Delta ticket not yet revalidated."
    - "Contact the traveller, offer the options the airline allows, and record their answer and the date you told them."
    - "If you cannot reach the traveller, log each attempt and escalate to the account owner before departure day."
    - "Reissue with the airline's schedule change endorsement when the ticket and PNR do not match."
    - "Test any refund against the airline's policy and the passenger protections on the route."
    - "On a flight from the EU, check whether the departure was brought forward by more than 1 hour before you treat it as a time change."
    - "Display the ticket again after the action and close the line only when ticket and PNR match."
    - "Each Friday, report the oldest open item, travellers not reached, refunds, and debit memos received for schedule changes."
---

Item 37 of the 41 in your Monday schedule change queue is a Thursday flight from Lisbon that now leaves 90 minutes earlier, and the queue has filed it as a time change. Your London servicing desk works the queue from the top, the way your airline schedule change process has always run. By lunchtime the easy items are closed, and the Lisbon traveller has still not been told.

**A schedule change queue sorts bookings by what the airline changed; your desk should work them by what the traveller is now owed and how soon they hear.**

## Why schedule changes land on the agency desk

An airline schedule change process is the routine an agency or OTA uses to clear involuntary changes every morning: triage the queue by risk, compare each ticket with its PNR, tell the traveller and record their answer, reissue with the airline's endorsement, test any refund against the airline's policy and the passenger protections that apply, and log every step.

Delta's [schedule change policy for travel agencies](https://pro.delta.com/content/agency/us/en/policy-library/schedule-change-and-irregular-operations/schedule-change-and-ticket-revalidation-policy.html) says approximately 20% of all schedule changes cannot be updated using Delta's automated revalidation, and in those cases the original issuing agency must update the PNR, manually reissue the ticket and notify the customer.

[American Airlines' schedule change guidance for agencies](https://saleslink.aa.com/en-US/resources/html/schedule-change.html) says the booking source is responsible for accepting the schedule change on the customer's behalf, notifying them and reissuing or revalidating the ticket. If the agency has still not processed the change by 3 days before departure, a debit memo will apply for non-compliance. Our guide to [agency debit memos](../agency-debit-memos/) covers disputing them.

## Where the airline schedule change process breaks

**The ticket and the booking stop agreeing.** Delta's guidance says that if the itinerary in the PNR and the ticket data do not match, the agency must reissue the ticket.

**Nobody asked the traveller.** Delta asks agencies reissuing for a major schedule change to enter an OSI message confirming that the agency has received confirmation from the customer of their acceptance.

**The ticket loses its history.** American Airlines says that if SKCHG is not documented in the endorsements of the current ticket, any subsequent change must be handled as a voluntary change.

## Triage the schedule change queue by risk

Work the queue by what could strand the traveller, not by arrival order. [Travelport's schedule change handler](https://support.travelport.com/webhelp/QueueControlConsole/Content/UserGuide/Handler_ScheduleChange.htm) lets an agency set separate queues for cancelled flights without an alternative flight and for invalid connections; put those at the top of the list.

1. **Cancelled flights with nothing booked in their place.** The traveller has no seat.
2. **Broken connections.** The booking looks complete but cannot be flown.
3. **Departures moved earlier.** A traveller who arrives for the old time misses the flight.
4. **Other major changes:** a new flight number, routing or airport, or a large time shift.
5. **Minor later departures** that leave every connection intact.
6. **Repeat alerts**, checked against the log and closed.

Within each group, work the nearest departure first.

## Check each booking against its ticket

For every item:

1. Display the ticket and compare every coupon with the itinerary in the PNR.
2. Check every connection on the new timings, not only the flight that moved.
3. Note the airline's reissue-by point: the date in American's SSR ADTK message, or 72 hours after the change for a Delta ticket not yet revalidated, when Delta says to reissue it as an even exchange.
4. Contact the traveller, offer the options the airline allows, and record their answer and the date you told them.
5. Reissue with the airline's schedule change endorsement when the ticket and PNR do not match.
6. Test any refund against the airline's policy and the passenger protections on the route.
7. Display the ticket again after the action and close the line only when ticket and PNR match.

If you cannot reach the traveller, log each attempt and escalate to the account owner before departure day.

> **The schedule change log:** booking reference, airline and route, old and new times, date of the alert, reissue-by point, contact attempts, date the traveller was told, options offered, traveller's answer, action taken (accepted, reissued, rebooked, refunded), refund test applied, ticket checked after the action, and closed by.

## Why a time change can be a cancellation

The queue sizes a change against limits your agency sets: Travelport's handler calls it a minor time change when the change in time is greater than or equal to the minor time limit but less than the major time limit that has been defined. By default, the handler accepts minor time changes automatically.

**Flights from the EU and the UK.** The European Commission's [Your Europe guide to air passenger rights](https://europa.eu/youreurope/citizens/travel/passenger-rights/air/index_en.htm) says a cancellation occurs when the departure time of the flight is brought forward by more than 1 hour. The same guide says a passenger informed of the cancellation less than 14 days prior to the scheduled departure date has a right to compensation, unless an exception applies, such as re-routing within set times or extraordinary circumstances. The airline has the obligation to prove if and when the passenger was personally informed. For flights departing from the UK, the [Civil Aviation Authority's cancellations guide](https://www.caa.co.uk/air-passengers/travel-problems-and-rights/flight-delays-and-cancellations/cancellations/) says a passenger with less than 14 days' notice of the cancellation may also be able to claim compensation.

So the date your desk reached the traveller is evidence, not admin. An alert left in your queue can push a traveller inside the 14-day line, and your log is the record.

These rules have been revised. The European Parliament's [file on the revision](https://oeil.europarl.europa.eu/oeil/en/procedure-file?reference=2013/0072(COD)) shows Regulation 2026/2202 published in the Official Journal on 2 October 2026, and [the adopted text](https://data.consilium.europa.eu/doc/document/PE-39-2026-REV-2/en/pdf) applies it 12 months after it enters into force. It puts the burden of proving whether and when they gave passengers the required information on air carriers and intermediaries, so your log becomes your own evidence too. Re-check the guide before October 2027.

**US flights.** The table compares the US Department of Transportation's [refund test](https://www.ecfr.gov/api/renderer/v1/content/enhanced/current/title-14?part=260) with one airline's policy.

| Source | Domestic | International |
|---|---|---|
| US DOT refund rule, significant change | 3 hours or more | 6 hours or more |
| American Airlines, no refund below | 3 hours | 4 hours |

Under the DOT rules a flight given a new flight number counts as a cancelled flight, but a [Federal Register notice of 7 July 2026](https://www.govinfo.gov/content/pkg/FR-2026-07-07/html/2026-13675.htm) extended the pause on enforcing that for flights merely renumbered, until 7 July 2027.

Log the airline's policy and each passenger rule as separate checks.

## Measure the queue every Friday

Each Friday, the queue owner reports to the servicing lead:

- the oldest open item and revalidations still pending;
- travellers not yet reached;
- earlier departures and cancellations on flights from the EU or UK, with the date each traveller was told;
- refunds offered and accepted;
- debit memos received for schedule changes.

Trace every schedule change debit memo back to its log line to see whether the queue missed it or the alert never arrived. Refunds that follow a change belong in the same routine as the rest of your [refund queue](../travel-refund-management/).

## Frequently asked questions

### How should a travel agency handle airline schedule changes?

Work the queue every morning by risk, not by arrival order. Compare each ticket with its PNR, tell the traveller and record when they were told, reissue with the airline's endorsement, test any refund, and keep one log line per booking.

### Does an earlier departure count as a cancellation under EU rules?

The European Commission's Your Europe guide says a cancellation occurs when the departure time of the flight is brought forward by more than 1 hour.

### When is a traveller due a refund after a schedule change on a US flight?

Under the US refund rule, a flight is significantly changed when, among other cases, the passenger is scheduled to depart earlier or arrive later by three hours or more on domestic itineraries or six hours or more on international ones. Airline policies can use different thresholds.

## Let travellers hear about the change from you first

The agent at the top of your Monday queue was never slow. Worked by risk, the Lisbon booking sits in the third group, not at item 37, and its traveller hears that morning, with the date on the log.

This queue falls between the desk that sees the alert and the account owner who knows the traveller, so give it one owner; a trained team can clear it while senior agents handle judgement calls. Keep waiver approvals, refund decisions on high-value tickets and calls to your most senior travellers in-house; hand over the queue, the checks and the log. With Dhiti, you share the process and volumes, we map the queue, and [a small pilot batch](../operations-pilot-first-30-days/) comes first so you can judge the quality.

Dhiti supports travel agencies, OTAs and TMCs with back-office operations, [customer and partner support](../../services/customer-support/), and quality and audit, with more than 200 trained specialists. If your travellers are hearing about schedule changes from the airline before they hear from you, we would be glad to help you build a morning queue routine that reaches them first.

---
title: "OTA virtual credit cards: the routine that stops hotels losing payments"
seo_title: "OTA virtual credit cards: stop losing hotel payments"
description: "Why hotels leave OTA virtual credit card payments uncharged, how Expedia and Booking.com cards expire, and a daily routine that collects every payment on time."
category: "Hotel operations"
image: "ota-virtual-credit-cards.webp"
imageAlt: "A hotel finance specialist checks OTA virtual card payments on her laptop beside a card terminal, with the hotel lobby behind her"
order: 33
date: "2026-12-17"
lead_magnet:
  title: "OTA virtual credit card collection checklist for hotels"
  type: "checklist"
  items:
    - "Pull the list of virtual cards that become active today from each OTA extranet or the PMS."
    - "Charge each card on or after its activation date, never before."
    - "Charge the amount the virtual card holds, not the amount on the PMS folio."
    - "Charge the full balance in one attempt, then post the payment and approval code on the folio."
    - "Log every declined virtual card with the reason and the date to try again."
    - "After a modification, cancellation or no-show, check the card amount before you charge."
    - "Know whether each OTA booking is net or gross, so commission is not paid twice."
    - "Check that city tax and fees are inside the virtual card amount, or collected from the guest."
    - "Each week, match every charged card against the OTA payment report and the folio."
    - "Sort uncharged virtual cards by check-out date and flag any card within 30 days of expiry."
    - "Remember Expedia virtual cards deactivate 6 months after check-out, and Booking.com cards must be charged within 12 months."
    - "Review each month: share of cards charged on time, uncharged value by age, and cards lost to expiry."
---

At 8:40 on a Monday in December, the finance lead at a 140-room hotel in Lisbon runs an ageing report on Expedia payments. It shows 23 virtual cards from June stays that were never charged, worth €9,480. Expedia virtual cards deactivate six months after check-out, so most of them stop working this month.

Nobody did anything wrong on purpose. The front desk thought finance charged them. Finance thought the PMS did it automatically. A few were tried before their activation date, declined, and nobody tried again.

**Hotels rarely lose OTA virtual card payments to fraud. They lose them because nobody owns the card after the guest leaves.**

## Why uncharged virtual cards cost hotels more than they look

OTA virtual credit cards are single-use cards that Expedia, Booking.com and other channels load with the money a guest has already paid them. The hotel must charge each card itself, inside a window set by the OTA. Payments are lost when cards are charged late, charged short or never charged before they expire.

The amounts are not small. Writing for HSMAI, Nathan Kellar of Marriott International said members of HSMAI's distribution advisory board commonly cite [roughly $13,000 per property per year](https://americas.hsmai.org/insight/virtual-credit-card-breakages-effect-on-hotel-profitability/) in unused virtual card value, found in forensic audits. The same article notes that reconciliation vendors can take up to 25% of whatever they recover.

A second view comes from RobosizeME, a company that sells reconciliation automation, so read it with that in mind. In one month, across 11 hotels and a single OTA, it found [$228,000 in virtual card balances not yet processed](https://www.hospitalitynet.org/opinion/4133354/how-much-money-is-sitting-in-your-ota-virtual-cards-right-now.html). Most would probably have been collected eventually, just late. It puts manual reconciliation at about 30 minutes a day per property, per OTA.

## How OTA virtual credit cards really work

The rules differ by channel, and most missed payments start with someone applying one OTA's rules to another.

With Expedia Collect bookings, the guest pays Expedia and the hotel charges an Expedia Virtual Card. Expedia's developer guide says the card number usually stays the same when a booking is modified, but [the card's amount and dates may be adjusted](https://developers.expediagroup.com/supply/lodging/docs/booking_apis/reservations/learn/evc) to match the new booking. Partner Central states that the [card deactivates 6 months after the check-out date](https://apps.expediapartnercentral.com/lodging/help/help-article/billing/expedia-virtual-card/find-the-expedia-virtual-card-information).

With Payments by Booking.com, the card has an activation date that follows the booking's policy. Booking.com's help pages say a [non-refundable booking can be charged once it becomes non-refundable](https://partner.booking.com/en-us/help/payments-payouts-invoices/payments-bookingcom/getting-paid-virtual-credit-cards-vccs-when), while a flexible one becomes active around the guest's check-in. Every card [must be charged within 12 months of check-out](https://partner.booking.com/en-us/help/policies-payments/payment-products/everything-you-need-know-about-virtual-credit-cards). After that, the funds go back to Booking.com and no new card is issued.

| Channel | When you can charge | When the card stops working |
|---|---|---|
| Expedia Virtual Card | From the activation shown on the reservation | 6 months after check-out |
| Booking.com virtual credit card | From the activation date, set by the booking's policy | 12 months after check-out |

One more detail matters for the amount. Expedia's guide says each booking states the exact amount available on the card and whether it is [a net or a gross amount](https://developers.expediagroup.com/supply/lodging/docs/booking_apis/booking_retrieval/getting_started/what-s-new-). On a gross booking, the hotel charges the full amount and Expedia invoices its commission separately. Charge what the card holds, not what the folio says.

## Where the money leaks

The HSMAI article lists the usual causes: cancellations, no-shows, timing, taxes, currency differences, front desk errors and systems that do not match. In practice, they fall into five groups.

**Never charged.** The card sat in the extranet because each team assumed another team had it.

**Charged too early.** A card tried before its activation date declines. The decline is noted, and then forgotten.

**Charged short.** A partial charge leaves a balance on the card, and nobody comes back for it.

**Tax and fee gaps.** City tax or resort fees were collected from the guest by the OTA but split wrongly by the interface, or never collected at all.

**Changed bookings.** After a modification, cancellation or no-show, the card amount changes, and the front desk charges the old figure.

None of these needs new software to fix. They need a list, a time of day and a person.

## The daily charge routine

Run this every morning, before the front desk gets busy. It takes minutes when it is done daily, and hours when it is done once a month.

1. **Pull today's list.** From each extranet or the PMS, list every virtual card that becomes active today, plus any card that declined yesterday.
2. **Check the amount.** Compare the card balance with the reservation. If the booking changed, use the amount on the card.
3. **Charge the full balance in one attempt.** Repeated small attempts on the same card can be blocked, and partial charges leave money behind.
4. **Post it to the folio.** Record the payment and the approval code against the reservation, so finance can match it later.
5. **Log every decline.** Write down the reason and the date to try again. A card that is not active yet is not a failed card.

Our [night audit checklist](../hotel-night-audit-checklist/) catches the room-level errors that create wrong card amounts in the first place.

## The weekly reconciliation

Once a week, match three things: what each card was loaded with, what you actually charged, and what the folio shows. Any line where the three disagree is an exception, and exceptions get a named owner and a due date. Our guide to [managing reconciliation exceptions](../reconciliation-exception-management/) shows how to keep that list short.

Then sort every uncharged card by check-out date. Anything within 30 days of its expiry goes to the top. For Expedia, that means June check-outs are urgent in December. For Booking.com, cards from stays twelve months earlier are the urgent ones.

Check city tax separately. RobosizeME describes [a four-star hotel that recovered](https://www.hospitalitynet.org/news/4133028/robosizeme-webinar-shows-how-automation-helps-hotels-tackle-ota-revenue-leakage-following-100000-recovery-at-four-star-hotel) more than €100,000 in uncollected city tax after years of leakage. One wrong tax setting repeats on every booking until someone looks.

## Make it the same at every property

Groups lose the most when each hotel runs its own version. In research published in May 2026, Conferma surveyed 50 hotel stakeholders and interviewed 10 US hotel leaders. [Only 40% said virtual card handling was consistent across their properties](https://www.conferma.com/resources/from-fragmentation-to-flow-new-research-highlights-why-payment-consistency-is-the-next-opportunity-for-us-hotels/), and 30% named staff training gaps as the barrier.

The fix is one written routine for every property, with three numbers reviewed each month:

- the share of cards charged within two days of activation
- the value of uncharged cards, by age
- the number and value of cards lost to expiry

The last number should be zero. If it is not, the routine has no owner.

## Frequently asked questions

### When can a hotel charge an Expedia virtual card?

From the activation shown on the reservation in Partner Central or your PMS. The card deactivates 6 months after check-out, so charge it well before then.

### How long do Booking.com virtual credit cards last?

Booking.com says every virtual credit card must be charged within 12 months of the guest's check-out date. After that, the funds return to Booking.com and no new card is issued.

### Why does an OTA virtual card decline?

Usually because it was charged before its activation date, for more than its balance, or after a booking change altered the amount. Check the activation date and balance on the reservation before trying again.

## Who should own virtual card collection

Virtual cards fall between the front desk, revenue and finance, so they often belong to nobody. The front desk sees the guest but not the extranet. Revenue sees the booking but not the bank. Finance sees the money only after it arrives.

The hotels that collect every payment give the whole routine to one owner: the daily charge list, the decline log, the weekly match and the monthly review. It is steady, rule-based work with fixed deadlines, which makes it a natural process to hand to a trained back-office team. Our guide on [what to hand over first, and what to keep](../travel-back-office-outsourcing/) explains how to decide.

With that routine, the Lisbon hotel charges each June card on the day it activates, and the December report shows nothing to chase.

Dhiti supports hotels, travel agencies and TMCs with [back-office operations](../../services/data-back-office/), accounts and finance support and partner support, with more than 200 trained specialists. If virtual card payments keep slipping past their expiry dates, we would be glad to help you build a collection routine that charges every card on time.

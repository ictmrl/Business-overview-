# Prompt for tutora: forecast data for the dashboard

Paste the text below into a Claude Code session in the **tutora** repository.

---

The business dashboard (Tutorise HQ) reads `GET /api/admin/stats` (Bearer token). Add a `forecast` section to that response so the dashboard can forecast revenue for the next 12 months. Don't change the existing sections.

Return one entry per subscription whose status is **active** or **trialing**. Do **not** include names, emails or any other personal details: only the fields below.

```json
"forecast": {
  "subscriptions": [
    {
      "id": "sub_123",
      "status": "active",
      "monthlyPrice": 14.99,
      "discount": { "percentOff": 50, "endsAt": "2027-03-05" },
      "trialEndsAt": null,
      "cancelAt": null,
      "startedAt": "2026-12-03",
      "hasPaymentMethod": true,
      "children": [ { "yearGroup": 11 }, { "yearGroup": 7 } ]
    }
  ]
}
```

Field rules:

- `id`: our subscription ID (the Stripe subscription ID is fine).
- `status`: `"active"` or `"trialing"`.
- `monthlyPrice`: the **full** price per month in **pounds**, before any discount. For annual plans, divide by 12. Include quantity if the price is per unit.
- `discount`: the discount that will apply to upcoming payments, or `null`.
  - `percentOff` (e.g. 50 for half price) **or** `amountOff` in pounds per month.
  - `endsAt`: the date (YYYY-MM-DD) the discount stops applying, i.e. the first payment date at full price. `null` if it never ends.
  - Look for the discount wherever we store it: our own database, or the Stripe subscription/customer discount (`discount.end`, or the coupon's `duration_in_months` from when it started). Ignore one-off ("once") coupons that have already been used.
- `trialEndsAt`: YYYY-MM-DD the trial ends, for trialing subscriptions; otherwise `null`.
- `cancelAt`: YYYY-MM-DD if the subscription is set to cancel (`cancel_at` / `cancel_at_period_end` → current period end); otherwise `null`.
- `startedAt`: YYYY-MM-DD the subscription started (Stripe `start_date`, or the trial start for a trial). The dashboard uses it to work out when an introductory half-price offer ends.
- `hasPaymentMethod`: `true` if the customer has a card (payment method) saved, so a trial will be charged automatically when it ends (Stripe: the subscription's `default_payment_method`, or the customer's `invoice_settings.default_payment_method`); otherwise `false`. The dashboard counts trials with a card as committed revenue.
- `children`: one entry per child (student) on this subscription, with `yearGroup` as a number (Year 7 = 7, Reception = 0). Use `null` if unknown.
  - If we bill **per child**, also give each child's share: `{ "yearGroup": 11, "monthlyPrice": 7.50 }`. If we bill **per family**, leave `monthlyPrice` off the children.

Keep it fast (one query with joins rather than one per subscription) and make sure the route stays admin-only. Add a test that the section contains no personal fields. Then tell me: whether billing is per child or per family, where the discount end date came from, and an example of the output for one subscription (with the ID shortened).

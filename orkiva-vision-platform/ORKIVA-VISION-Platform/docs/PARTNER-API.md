# ORKIVA partner API (programmatic selling)

For exchanges and DSPs that buy ORKIVA screens by machine. The ORKIVA team
adds a partner on the admin page and gives them a key once. Only a hash of the
key is stored; turning the key off on the admin page stops it at once.

Send every call to the website's own address, for example
`https://<website address>/api/partner/inventory`. Where the server answers only
requests that come through the website (website-only access, `ORKIVA_EDGE_SECRET`),
calls to the server's own address get `403 Not available`.

Every call sends:

```
Authorization: Partner opk_ptn-xxxxxxxxxx.<secret>
```

`Authorization: Bearer opk_ptn-...` works too.

Limits: 60 calls a minute per partner, 120 per address.

## GET /api/partner/inventory

Open screens as an OpenRTB 2.6 / OpenOOH style list. Each `dooh` item has the
screen id, OpenOOH venue type, owner, place (`geo`), format (size, seconds per
spot, accepted files), open hours, daily audience (`audience.dailyimps`, with
`source` = counter, owner or estimate) and the floor price
(`deal.bidfloor`, AED per 1000 views, before VAT and the ORKIVA service fee).

## POST /api/partner/orders

```json
{
  "externalId": "your-order-id",
  "bidCpm": 95,
  "title": "Winter sale",
  "copy": "Words on the ad",
  "dataUrl": "data:image/png;base64,...",
  "screens": ["scr-..."],
  "validFrom": "2027-01-10T00:00:00+04:00",
  "validTo": "2027-01-20T00:00:00+04:00",
  "dailyHours": { "start": "07:00", "end": "23:00" }
}
```

- `bidCpm` is optional. If sent, it must be at or above every screen's floor.
- The same `externalId` returns the same order, so a retry never books twice.
- The order goes through the UAE content check and waits for the regulator,
  like any ad. Nothing plays without the regulator's signed approval.
- Slots are held while it waits. The invoice is made on approval and billed to
  the partner.
- `moment` and `liveLine` work as on Send an ad.

Answer: `201` with `{ id, externalId, status, check, price, ... }`.

## GET /api/partner/orders/:id

The order's status: `waiting`, `approved`, `refused` or `cancelled`, with the
regulator's note and the invoice id once approved.

## Not yet

Real-time bidding on each play needs a signed agreement with an exchange and
its bid endpoint. This API is the part an exchange integrates first.

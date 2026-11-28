# Navigation Flow — England Orders app

Screen IDs as in [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md). The app has **no side menu**: the Orders home
(EO-03) is the root with a bottom tab bar of four order lists; everything else is a pushed sub-screen with a back
button, or a sheet/dialog over the current screen.

```mermaid
flowchart TD
  start((App start)) --> EO01[EO-01 Splash / session restore]
  EO01 -- no token / 401 --> EO02[EO-02 Login]
  EO01 -- token OK --> EO03
  EO02 -- signed in --> EO03
  subgraph Home[EO-03 Orders home — bottom tab bar]
    T1[آج کے آرڈر tab=today]
    T2[گزشتہ کل tab=yesterday]
    T3[پچھلے آرڈر tab=previous]
    T4[تمام آرڈر tab=all]
  end
  EO03((EO-03)) --- Home
  EO03 -- filter button --> EO04[[EO-04 Filter sheet]]
  EO04 -- apply --> EO03
  EO03 -- website card --> EO05[EO-05 Website order detail]
  EO03 -- ERP card --> EO06[EO-06 ERP sale detail]
  EO03 -- call --> EO15{{EO-15 Call confirm}}
  EO03 -- gear --> EO11[EO-11 Settings]
  EO05 -- edit delivery --> EO07[[EO-07 Delivery sheet]]
  EO06 -- edit delivery --> EO07
  EO05 -- Builty tile, uploaded --> EO08[EO-08 Builty viewer]
  EO06 -- Builty tile, uploaded --> EO08
  EO05 -- Builty tile, missing --> EO09[EO-09 Builty upload]
  EO06 -- Builty tile, missing --> EO09
  EO08 -- replace --> EO09
  EO09 -- saved --> EO08
  EO08 -- WhatsApp --> EO14[[EO-14 Share sheet]]
  EO05 -- ERP invoice --> EO10[EO-10 ERP invoice link]
  EO10 -- unlink --> EO15
  EO11 --> EO12[EO-12 My account]
  EO11 --> EO13[EO-13 Notifications]
  EO13 -- row --> EO05
  EO13 -- row --> EO06
  EO11 -- logout --> EO15
  EO12 -- logout --> EO15
  EO15 -- logout confirmed --> EO02
  push([EO-16 Push tap]) --> EO05
  push --> EO06
  restore([EO-17 Camera restore]) --> EO09
  any([Any screen: 401]) --> EO02
```

## Routes

| Route | Screen | Notes |
|---|---|---|
| (no route — app start) | EO-01 | Shown until the stored token is checked |
| (no route — signed out) | EO-02 | Replaces everything while there is no user |
| `/` `?tab=&q=&status=&builty=&origin=&from=&to=` | EO-03 / EO-04 | Tab, search and filters live in the URL so Back restores them |
| `/orders/:id` | EO-05 | Website order |
| `/erp-sales/:id` | EO-06 | ERP sale (ids overlap with website orders — always keep the origin) |
| `/orders/:id/builty`, `/erp-sales/:id/builty` | EO-08 | |
| `/orders/:id/builty/upload`, `/erp-sales/:id/builty/upload` | EO-09 | |
| `/orders/:id/erp-link` | EO-10 | Website orders only |
| `/settings` | EO-11 | |
| `/account` | EO-12 | |
| `/notifications` | EO-13 | |
| anything else | → `/` | |

Notification and push `route` values are these same strings (e.g. `/orders/12`, `/erp-sales/7`); open only routes
that match this table.

## Back behaviour (Android, mirror on iOS where it applies)

1. A sheet or dialog is open → close it.
2. EO-03 with search or filters → clear them; on another tab → go to Today; otherwise leave the app.
3. Sub-screens → previous screen. EO-07 and EO-09 ask before discarding unsaved changes.

## Tabs

| Tab | `tab=` | Dates (server `meta.ranges`) |
|---|---|---|
| آج کے آرڈر | `today` | business today (Pakistan) |
| گزشتہ کل | `yesterday` | the day before |
| پچھلے آرڈر | `previous` | previous calendar week, Monday–Sunday |
| تمام آرڈر | `all` | no date condition |

There is no Tomorrow tab (`tomorrow` exists on the server only for old Android builds).

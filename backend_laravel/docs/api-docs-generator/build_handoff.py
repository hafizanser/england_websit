#!/usr/bin/env python3
"""
Writes the screen-centred iOS handoff documents from the same data as the Swagger build:
  APP-SCREEN-INVENTORY.md, NAVIGATION-FLOW.md, SCREEN-TO-API-MAPPING.md, SCREEN-API-MATRIX.csv,
  API-MASTER-INVENTORY.md, API-REQUEST-RESPONSE-EXAMPLES.md, IOS-DATA-MODELS.md, EnglandOrdersModels.swift

    python3 build_handoff.py --spec out/openapi.json --capture /tmp/cap --out handoff
"""
import argparse
import csv
import glob
import io
import json
import os
import re

from build_screen_docs import SCREENS, USE, CAPTURE_FOR, SCREEN_NAME
from screens_detail import D

AUTH = {"StaffAppBearer": "Bearer app token"}

# Stable API reference ids used across the package (unchanged from the 25 Nov 2026 handoff).
REF = {"POST /app/auth/login": "A01", "POST /app/auth/logout": "A02", "GET /app/auth/me": "A03", "GET /app/orders": "A04",
       "GET /app/orders/{id}": "A05", "GET /app/erp-sales/{id}": "A06", "PATCH /app/orders/{id}/delivery": "A07",
       "PATCH /app/erp-sales/{id}/delivery": "A08", "GET /app/orders/{id}/builty": "A09", "GET /app/erp-sales/{id}/builty": "A10",
       "POST /app/orders/{id}/builty/{side}": "A11", "POST /app/erp-sales/{id}/builty/{side}": "A12",
       "GET /app/orders/{id}/builty/{side}/image": "A13", "GET /app/erp-sales/{id}/builty/{side}/image": "A14",
       "GET /app/orders/{id}/erp-link": "A15", "POST /app/orders/{id}/erp-link": "A16", "DELETE /app/orders/{id}/erp-link": "A17",
       "GET /app/notifications": "A18", "POST /app/notifications/{id}/read": "A19", "POST /app/notifications/read-all": "A20",
       "POST /app/devices": "A21", "POST /app/devices/unregister": "A22", "POST /app/erp-sales/sync": "U01",
       "GET /app/orders/{id}/erp-sync": "U02", "POST /app/orders/{id}/erp-sync/retry": "U03", "GET /app/erp-sales/{id}/erp-sync": "U04",
       "POST /app/erp-sales/{id}/erp-sync/retry": "U05", "POST /app/orders/{id}/slip": "U06", "GET /app/orders/{id}/slip": "U07"}


def op(spec, k):
    m, p = k.split(" ", 1)
    return spec["paths"][p][m.lower()]


def auth_of(o, path):
    if "/image" in path:
        return "Signed URL (no header)"
    sec = o.get("security", [])
    if not sec:
        return "None"
    names = [list(s)[0] for s in sec if s]
    opt = any(not s for s in sec)
    return AUTH.get(names[0], names[0]) + (" (optional)" if opt else "")


def response_fields(spec, o):
    for st in ("200", "201"):
        r = o["responses"].get(st)
        if not r:
            continue
        js = r.get("content", {}).get("application/json")
        if not js:
            return "image bytes" if r.get("content") else ""
        data = js["schema"].get("properties", {}).get("data", {}).get("properties", {})
        return ", ".join(f"`{k}`" for k in data)
    return ""


def split_keys(api):
    """'GET /a | GET /b' → ['GET /a', 'GET /b']; 'GET …/builty/{side}/image' → both variants."""
    out = []
    for part in [x.strip() for x in api.split("|")]:
        if "…" in part:
            m, p = part.split(" ", 1)
            for base in ("/app/orders/{id}", "/app/erp-sales/{id}"):
                out.append(m + " " + p.replace("…", base))
        else:
            out.append(part)
    return out


def inventory(spec):
    s = io.StringIO()
    w = s.write
    w("# App Screen Inventory — England Orders (iOS handoff)\n\n")
    w("Audited screen by screen from the current app source (`mobile-app/src`, v1.8.3 with the 26 Nov 2026 redesign) on "
      "27 Nov 2026. Every screen, sheet, dialog and background flow has a unique **Screen ID** (EO-01 … EO-17) used "
      "everywhere in this package, in Swagger (`x-screens`, screen tags) and in the Postman folders.\n\n")
    w(f"**Total: {len(SCREENS)} screens** — 11 full screens, 3 sheets/overlays (EO-04, EO-07, EO-14), 1 dialog set "
      "(EO-15), 2 background flows (EO-16, EO-17).\n\n")
    w("| ID | Screen | Route | Purpose |\n|---|---|---|---|\n")
    for sid, n, r, d in SCREENS:
        w(f"| [{sid}](#{sid.lower()}) | {n} | `{r.replace('|', chr(92) + '|')}` | {d} |\n")
    for sid, n, r, d in SCREENS:
        x = D[sid]
        w(f"\n---\n\n## {sid}\n\n### {n}\n\n- **Route:** `{r}`\n- **Source:** `{x['file']}`\n- **Purpose:** {d}\n\n")
        w("**UI components**\n\n" + "".join(f"- {c}\n" for c in x["components"]) + "\n")
        w("**Data displayed**\n\n" + "".join(f"- {c}\n" for c in x["data"]) + "\n")
        w("**User actions**\n\n" + "".join(f"- {c}\n" for c in x["actions"]) + "\n")
        w("**API calls**\n\n")
        if x["apis"]:
            w("| Endpoint | Request / why |\n|---|---|\n")
            for api, why in x["apis"]:
                w(f"| `{api.replace('|', chr(92) + '|')}` | {why.replace('|', chr(92) + '|')} |\n")
        else:
            w("None — this flow uses data already on the phone.\n")
        st = x["states"]
        w("\n**States**\n\n| Loading | Empty | Error | Success |\n|---|---|---|---|\n")
        w(f"| {st['loading']} | {st['empty']} | {st['error']} | {st['success']} |\n\n")
        w("**Navigates to:** " + ", ".join(x["nav"]) + "\n")
    return s.getvalue()


def navigation():
    return """# Navigation Flow — England Orders app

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
"""


def mapping(spec):
    s = io.StringIO()
    w = s.write
    w("# Screen-to-API Mapping — England Orders app\n\n")
    w("Every screen of [APP-SCREEN-INVENTORY.md](APP-SCREEN-INVENTORY.md) with every API call it makes. Base URL "
      "`https://englandwaly.com/api`. Generated from the same data as the Swagger file, and checked by "
      "`tests/Feature/ScreenApiContractTest.php` (every row below is called in that test).\n\n")
    w("| " + " | ".join(COLS) + " |\n|" + "---|" * len(COLS) + "\n")
    esc = lambda v: v.replace("|", "\\|")  # noqa: E731
    for r in matrix_rows(spec):
        w("| " + " | ".join(f"`{esc(r[k])}`" if k in ("API Endpoint", "Navigation Route") and r[k] != "— (no API)" else esc(r[k]) for k in COLS) + " |\n")
    w("\n## Screens that call more than one API, and why\n\n")
    for sid, n, r, d in SCREENS:
        keys = sorted({k for k, v in USE.items() if sid in v})
        if len(keys) > 1:
            why = {
                "EO-03": "the list call carries everything for the cards, tabs and counts; the notifications call is the shared 60 s poll for the unread dot (separate resource, also used by EO-11/EO-13).",
                "EO-04": "uses only the list endpoint (listed twice because EO-03 shares it).",
                "EO-05": "detail JSON + the Builty thumbnail bytes from the signed URLs the detail already contains.",
                "EO-06": "as EO-05 for an ERP sale.",
                "EO-07": "one PATCH per origin (website / ERP); a screen instance calls only one of them.",
                "EO-08": "Builty refresh (new signed URLs), the image bytes, and the order detail for the share text.",
                "EO-09": "the detail for the order_code/summary, then one multipart POST per side (front, then back).",
                "EO-10": "read link + candidates, create link, delete link — three user actions.",
                "EO-11": "unread badge (shared poll), user (from launch), logout + push-token removal.",
                "EO-12": "user (from launch) and logout.",
                "EO-13": "list, mark one, mark all — three user actions.",
                "EO-14": "image bytes + order details already loaded by EO-08.",
                "EO-15": "the confirmed action of the dialog (logout or unlink).",
                "EO-16": "register, unregister and mark-read when a push is tapped.",
                "EO-01": "token check only (and the shared me)."}.get(sid, "")
            w(f"- **{sid} {n}:** {why}\n")
    w("\nNo screen has to merge unrelated responses: each screen's main data comes from one endpoint (EO-03 → "
      "`GET /app/orders`, EO-05/06 → the detail, EO-08 → the Builty endpoint, EO-10 → the ERP-link endpoint, EO-13 → "
      "notifications).\n")
    w("\n## Shared APIs (one endpoint, several screens)\n\n| Endpoint | Screens |\n|---|---|\n")
    for k, v in USE.items():
        if len([x for x in v if x.startswith("EO")]) > 1:
            w(f"| `{k}` | " + ", ".join(f"{x} {SCREEN_NAME[x]}" for x in v) + " |\n")
    w("\n## App endpoints no screen calls\n\n| Endpoint | Why it exists |\n|---|---|\n")
    why = {"POST /app/erp-sales/sync": "Manual ERP refresh. The server already refreshes during `GET /app/orders` (at most every 60 s); `Api.syncErp` exists in the Android client but nothing calls it.",
           "GET /app/orders/{id}/erp-sync": "Builty → ERP sending status; the screens read `erp_link.sync` from the detail instead.",
           "POST /app/orders/{id}/erp-sync/retry": "Manual resend; the server retries by itself.",
           "GET /app/erp-sales/{id}/erp-sync": "As above, for ERP sales.",
           "POST /app/erp-sales/{id}/erp-sync/retry": "As above, for ERP sales.",
           "POST /app/orders/{id}/slip": "Legacy APK 1.1.x upload — iOS must not use it.",
           "GET /app/orders/{id}/slip": "Legacy APK 1.1.x image — iOS must not use it."}
    for k, v in USE.items():
        if v in (["*"], ["legacy"]):
            w(f"| `{k}` | {why[k]} |\n")
    w("\n## Completeness check\n\n")
    app_ops = [m.upper() + " " + p for p, ops in spec["paths"].items() for m in ops if p.startswith("/app/")]
    unmapped = [k for k in app_ops if k not in USE]
    no_api = [sid for sid, *_ in SCREENS if not any(sid in v for v in USE.values())]
    w(f"- App endpoints in Swagger: **{len(app_ops)}**; mapped to a screen: **{sum(1 for k in app_ops if USE.get(k, ['*']) not in (['*'], ['legacy']))}**; "
      f"support-only: **{sum(1 for k in app_ops if USE.get(k) == ['*'])}**; legacy: **{sum(1 for k in app_ops if USE.get(k) == ['legacy'])}**; unmapped: **{len(unmapped)}**.\n")
    w(f"- Screens: **{len(SCREENS)}**; without an API of their own: **{', '.join(no_api) or 'none'}** (EO-17 reuses EO-09's upload).\n")
    w("- Every clickable action that reads, creates, updates, uploads, downloads, shares or deletes is listed in the "
      "UI Actions column. Actions with **no API** (call, WhatsApp, theme, show password, switch Builty side, local photo "
      "pick/remove) are marked as such in the inventory.\n")
    return s.getvalue()


COLS = ["Screen ID", "Screen Name", "Navigation Route", "API Endpoint", "Method", "Authentication", "UI Actions", "Response Data", "Ref"]

ACTIONS = {
    ("EO-01", "GET /app/auth/me"): "App start (automatic)",
    ("EO-02", "POST /app/auth/login"): "Sign in button",
    ("EO-03", "GET /app/orders"): "Open screen, switch tab, search, refresh, 60 s auto-refresh, scroll for more",
    ("EO-03", "GET /app/notifications"): "Background poll every 60 s (gear dot)",
    ("EO-04", "GET /app/orders"): "Apply filters",
    ("EO-05", "GET /app/orders/{id}"): "Open card / notification / push",
    ("EO-05", "GET /app/orders/{id}/builty/{side}/image"): "Builty thumbnails load",
    ("EO-06", "GET /app/erp-sales/{id}"): "Open ERP card / notification / push",
    ("EO-06", "GET /app/erp-sales/{id}/builty/{side}/image"): "Builty thumbnails load",
    ("EO-07", "PATCH /app/orders/{id}/delivery"): "Save (website order)",
    ("EO-07", "PATCH /app/erp-sales/{id}/delivery"): "Save (ERP sale)",
    ("EO-08", "GET /app/orders/{id}/builty"): "Open viewer (website)",
    ("EO-08", "GET /app/erp-sales/{id}/builty"): "Open viewer (ERP)",
    ("EO-08", "GET /app/orders/{id}/builty/{side}/image"): "Show photo, download",
    ("EO-08", "GET /app/erp-sales/{id}/builty/{side}/image"): "Show photo, download",
    ("EO-08", "GET /app/orders/{id}"): "Share text details",
    ("EO-08", "GET /app/erp-sales/{id}"): "Share text details",
    ("EO-09", "GET /app/orders/{id}"): "Open upload (website)",
    ("EO-09", "GET /app/erp-sales/{id}"): "Open upload (ERP)",
    ("EO-09", "POST /app/orders/{id}/builty/{side}"): "Save photos (front, then back)",
    ("EO-09", "POST /app/erp-sales/{id}/builty/{side}"): "Save photos (front, then back)",
    ("EO-10", "GET /app/orders/{id}/erp-link"): "Open screen, search candidates",
    ("EO-10", "POST /app/orders/{id}/erp-link"): "Link (after typing the invoice number)",
    ("EO-10", "DELETE /app/orders/{id}/erp-link"): "Unlink (after confirm)",
    ("EO-11", "GET /app/auth/me"): "User shown (from launch)",
    ("EO-11", "POST /app/auth/logout"): "Logout (after confirm)",
    ("EO-11", "GET /app/notifications"): "Unread badge",
    ("EO-11", "POST /app/devices/unregister"): "Logout, when push was registered",
    ("EO-12", "GET /app/auth/me"): "Username/role shown (from launch)",
    ("EO-12", "POST /app/auth/logout"): "Logout (after confirm)",
    ("EO-12", "POST /app/devices/unregister"): "Logout, when push was registered",
    ("EO-13", "GET /app/notifications"): "Open screen, refresh",
    ("EO-13", "POST /app/notifications/{id}/read"): "Open an unread row",
    ("EO-13", "POST /app/notifications/read-all"): "Mark all read",
    ("EO-14", "GET /app/orders/{id}"): "Share text (already loaded)",
    ("EO-14", "GET /app/erp-sales/{id}"): "Share text (already loaded)",
    ("EO-14", "GET /app/orders/{id}/builty/{side}/image"): "Send to WhatsApp",
    ("EO-14", "GET /app/erp-sales/{id}/builty/{side}/image"): "Send to WhatsApp",
    ("EO-15", "POST /app/auth/logout"): "Logout confirm → OK",
    ("EO-15", "DELETE /app/orders/{id}/erp-link"): "Unlink confirm → OK",
    ("EO-16", "POST /app/devices"): "After sign-in / token refresh (automatic)",
    ("EO-16", "POST /app/devices/unregister"): "Logout",
    ("EO-16", "POST /app/notifications/{id}/read"): "Push tapped",
}


def matrix_rows(spec):
    rows = []
    for sid, n, r, d in SCREENS:
        keys = [k for k, v in USE.items() if sid in v]
        if not keys:
            rows.append({"Screen ID": sid, "Screen Name": n, "Navigation Route": r, "API Endpoint": "— (no API)", "Method": "—",
                         "Authentication": "—", "UI Actions": "; ".join(D[sid]["actions"]), "Response Data": "—", "Ref": "—"})
        for k in keys:
            m, p = k.split(" ", 1)
            o = op(spec, k)
            rows.append({"Screen ID": sid, "Screen Name": n, "Navigation Route": r, "API Endpoint": p, "Method": m, "Ref": REF[k],
                         "Authentication": auth_of(o, p), "UI Actions": ACTIONS.get((sid, k), "—"),
                         "Response Data": response_fields(spec, o)})
    missing = [(r["Screen ID"], r["Method"] + " " + r["API Endpoint"]) for r in rows if r["UI Actions"] == "—" and r["Method"] != "—"]
    if missing:
        raise SystemExit(f"rows without a UI action: {missing}")
    return rows


def matrix_csv(spec):
    s = io.StringIO()
    w = csv.DictWriter(s, fieldnames=COLS, lineterminator="\n")
    w.writeheader()
    for r in matrix_rows(spec):
        w.writerow({k: v.replace("`", "") for k, v in r.items()})
    return s.getvalue()


def api_index(spec):
    s = io.StringIO()
    w = s.write
    w("# API Index — England Orders\n\n")
    app_ops = [(p, m, o) for p, ops in spec["paths"].items() for m, o in ops.items() if p.startswith("/app/")]
    other = [(p, m, o) for p, ops in spec["paths"].items() for m, o in ops.items() if not p.startswith("/app/")]
    w(f"Swagger version **{spec['info']['version']}**: {len(app_ops) + len(other)} operations on {len(spec['paths'])} paths — "
      f"**{len(app_ops)} England Orders app operations** (`/app/*`) and {len(other)} website / customer / admin / system "
      "operations that the app never calls.\n\n")
    w("Ids **A01–A22** are the endpoints the screens call, **U01–U07** the app endpoints no screen calls (support / legacy). "
      "They are used by [END-TO-END-WORKFLOWS.md](END-TO-END-WORKFLOWS.md) and the integration guide. Full request/response "
      "contracts: Swagger (`/api/docs/`) and [API-REQUEST-RESPONSE-EXAMPLES.md](API-REQUEST-RESPONSE-EXAMPLES.md).\n\n")
    w("## England Orders app (`/app/*`)\n\n| Id | Method | Path | Summary | Auth | Screens | Rate limit |\n|---|---|---|---|---|---|---|\n")
    app_ops.sort(key=lambda x: REF[x[1].upper() + " " + x[0]])
    for i, (p, m, o) in enumerate(app_ops, 1):
        k = m.upper() + " " + p
        scr = USE[k]
        scr_t = "support (no screen)" if scr == ["*"] else "legacy" if scr == ["legacy"] else ", ".join(scr)
        rl = ", ".join(x for x in re.findall(r"`(throttle:[^`]+)`", o["description"])) or "—"
        w(f"| {REF[k]} | {m.upper()} | `{p}` | {o['summary']} | {auth_of(o, p)} | {scr_t} | {rl} |\n")
    w("\n## Website, customer, admin and system (not used by the app)\n\n| Method | Path | Summary | Module |\n|---|---|---|---|\n")
    for p, m, o in other:
        w(f"| {m.upper()} | `{p}` | {o['summary']} | {o['tags'][0]} |\n")
    return s.getvalue()


def examples(caps):
    s = io.StringIO()
    w = s.write
    w("# Request and Response Examples — England Orders app\n\n")
    w("Every example below is an **actual response** of this backend, captured by `tests/Feature/ScreenApiContractTest.php` "
      "against a throw-away database with TEST records (no real customers, invoices or credentials; the login token is "
      "replaced by a placeholder). Grouped by screen. The same examples are in Swagger and in the Postman collection.\n")
    by_screen = {}
    for name in sorted(caps):
        by_screen.setdefault(name.split("_")[0], []).append(name)
    for sid, n, r, d in SCREENS:
        names = by_screen.get(sid, [])
        if not names:
            continue
        w(f"\n## {sid} · {n}\n")
        for name in names:
            c = caps[name]
            req = c["request"]
            w(f"\n### `{name}` — {req['method']} {req['path']} → {c['status']}\n\n")
            if req.get("body"):
                body = {k: ("<binary JPEG>" if str(v).startswith("<binary") else v) for k, v in req["body"].items()}
                w(("multipart/form-data" if req.get("multipart") else "Request body") + ":\n\n```json\n" + json.dumps(body, indent=2, ensure_ascii=False) + "\n```\n\n")
            w("Response:\n\n```json\n" + json.dumps(c["response"], indent=2, ensure_ascii=False) + "\n```\n")
    return s.getvalue()


# ------------------------------------------------------------------------------------------------ Swift models
def swift_type(sch, spec, name_hint, structs, required=False):
    while "$ref" in sch:
        ref = sch["$ref"].split("/")[-1]
        target = spec["components"]["schemas"][ref]
        if "allOf" in target or target.get("type") == "object":
            build_struct(ref, target, spec, structs)
            return ref + ("?" if target.get("nullable") or not required else "")
        sch = target
    t = sch.get("type")
    opt = "?" if (sch.get("nullable") or not required) else ""
    if t == "string":
        return "String" + opt
    if t == "integer":
        return "Int" + opt
    if t == "number":
        return "Double" + opt
    if t == "boolean":
        return "Bool" + opt
    if t == "array":
        inner = swift_type(sch.get("items", {}), spec, name_hint + "Item", structs, True)
        return f"[{inner}]" + opt
    if t == "object" or "properties" in sch:
        if not sch.get("properties"):
            return "JSONValue" + opt
        build_struct(name_hint, sch, spec, structs)
        return name_hint + opt
    return "JSONValue" + opt


def camel(k):
    p = k.split("_")
    return p[0] + "".join(x[:1].upper() + x[1:] for x in p[1:])


def build_struct(name, sch, spec, structs):
    if name in structs:
        return
    structs[name] = None
    props = {}
    for part in sch.get("allOf", [sch]):
        part = spec["components"]["schemas"][part["$ref"].split("/")[-1]] if "$ref" in part else part
        props.update(part.get("properties", {}))
    lines = []
    for k, v in props.items():
        t = swift_type(v, spec, name + k[:1].upper() + camel(k)[1:], structs, False)
        desc = v.get("description", "")
        lines.append((camel(k), t, k, desc))
    structs[name] = lines


def swift(spec):
    structs = {}
    roots = {}
    for k, v in USE.items():
        if v == ["legacy"]:
            continue
        o = op(spec, k)
        for st in ("200", "201"):
            r = o["responses"].get(st, {}).get("content", {}).get("application/json")
            if r:
                data = r["schema"]["properties"]["data"]
                nm = "".join(x.capitalize() for x in re.sub(r"[{}]", "", k.split(" ", 1)[1]).replace("-", "/").split("/") if x and x != "app") or "Root"
                nm = k.split(" ")[0].capitalize() + nm + "Data"
                build_struct(nm, data, spec, structs)
                roots[k] = nm
    build_struct("AppError", spec["components"]["schemas"]["AppError"], spec, structs)
    out = io.StringIO()
    w = out.write
    w("// EnglandOrdersModels.swift — generated from openapi.json (" + spec["info"]["version"] + ") by build_handoff.py.\n")
    w("// Do not edit by hand: regenerate when the API changes. JSON keys are the backend's exact names (CodingKeys).\n")
    w("// Every property is optional unless the schema guarantees it, so a new server field never breaks decoding.\n\n")
    w("import Foundation\n\n")
    w("/// The England Orders app envelope: every `/app/*` JSON response.\n")
    w("public struct AppEnvelope<T: Decodable>: Decodable {\n    public let error: Bool\n    public let message: String\n    public let code: Int\n    public let data: T?\n}\n\n")
    w("/// Any JSON value (used for free-form objects such as `result` or `fields`).\n")
    w("public enum JSONValue: Codable, Equatable {\n    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null\n"
      "    public init(from decoder: Decoder) throws {\n        let c = try decoder.singleValueContainer()\n"
      "        if c.decodeNil() { self = .null } else if let b = try? c.decode(Bool.self) { self = .bool(b) }\n"
      "        else if let n = try? c.decode(Double.self) { self = .number(n) } else if let s = try? c.decode(String.self) { self = .string(s) }\n"
      "        else if let a = try? c.decode([JSONValue].self) { self = .array(a) } else { self = .object(try c.decode([String: JSONValue].self)) }\n    }\n"
      "    public func encode(to encoder: Encoder) throws {\n        var c = encoder.singleValueContainer()\n"
      "        switch self { case .string(let s): try c.encode(s); case .number(let n): try c.encode(n); case .bool(let b): try c.encode(b)\n"
      "        case .object(let o): try c.encode(o); case .array(let a): try c.encode(a); case .null: try c.encodeNil() }\n    }\n}\n\n")
    for name, lines in structs.items():
        w(f"public struct {name}: Codable {{\n")
        for prop, t, key, desc in lines:
            if desc:
                w(f"    /// {desc}\n")
            w(f"    public let {prop}: {t if t.endswith('?') else t + '?'}\n")
        w("\n    enum CodingKeys: String, CodingKey {\n")
        for prop, t, key, desc in lines:
            w(f"        case {prop}" + (f' = "{key}"' if prop != key else "") + "\n")
        w("    }\n}\n\n")
    w("// Response type of each endpoint the screens call: AppEnvelope<…>.\n")
    w("public enum EnglandOrdersEndpoints {\n")
    for k, nm in roots.items():
        w(f"    // {k} → AppEnvelope<{nm}>\n")
    w("}\n")
    return out.getvalue(), structs, roots


def swift_coverage(caps, spec, structs, roots):
    """Every key of every captured response must be a property of the generated model (or inside a JSONValue)."""
    missing = []

    def walk(v, name):
        lines = structs.get(name)
        if lines is None or not isinstance(v, dict):
            return
        props = {key: t for _, t, key, _ in lines}
        for k, x in v.items():
            if k not in props:
                missing.append(f"{name}.{k}")
                continue
            t = props[k].rstrip("?")
            if t.startswith("["):
                inner = t[1:-1].rstrip("?")
                for y in (x or [])[:5]:
                    walk(y, inner)
            elif t in structs:
                walk(x, t)
    for k, names in CAPTURE_FOR.items():
        if k not in roots:
            continue
        for n in names:
            c = caps[n]
            if c["status"] < 400:
                walk(c["response"]["data"], roots[k])
            else:
                walk(c["response"], "AppError")
    return missing


def models_md(structs, roots):
    s = io.StringIO()
    w = s.write
    w("# iOS Data Models\n\n")
    w("Swift `Codable` models generated from the Swagger schemas: **[EnglandOrdersModels.swift](EnglandOrdersModels.swift)** "
      "(drop it into the Xcode project). Regenerate with `build_handoff.py` whenever the API changes.\n\n")
    w("## Rules\n\n- Decode every `/app/*` response as `AppEnvelope<T>`; check `error` before reading `data`. Errors decode as "
      "`AppEnvelope<AppErrorData>` — `data.reason` is the stable machine code, `message` is for display, `data.fields` holds "
      "validation messages.\n- JSON keys are mapped with explicit `CodingKeys` (no `convertFromSnakeCase` needed). "
      "`createdAt` in notifications is already camelCase.\n- All properties are optional, so an added server field or a "
      "missing optional one never breaks decoding; the screens decide what is required to render.\n- **Dates:** keep as "
      "`String`. Business dates (`order_date`, `delivery_date`, `effective_date`, `today`, `meta.today`, `meta.ranges.*`, "
      "`sale_date`) are `YYYY-MM-DD` days in Pakistan time — never convert them to the phone's time zone. Timestamps "
      "(`placed_at`, `uploaded_at`, `checked_at`, `createdAt`, `url_expires_at`) are ISO-8601 with offset.\n- **Money:** "
      "`total`, `payment.amount/paid/remaining`, `candidates[].total`, `erp_link.total` are returned but **the app shows no "
      "prices** — show `payment.status` only.\n- **Ids:** website order ids and ERP sale ids overlap. Identify a record by "
      "`key` (`web-12`, `erp-12`) or by (`origin`, `id`).\n\n")
    w("## Models per endpoint\n\n| Endpoint | `data` model |\n|---|---|\n")
    for k, nm in roots.items():
        w(f"| `{k}` | `{nm}` |\n")
    w("\n## Model fields\n")
    for name, lines in structs.items():
        w(f"\n### `{name}`\n\n| Swift | JSON key | Type | Notes |\n|---|---|---|---|\n")
        for prop, t, key, desc in lines:
            w(f"| `{prop}` | `{key}` | `{t}` | {desc} |\n")
    return s.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", required=True)
    ap.add_argument("--capture", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    spec = json.load(open(a.spec, encoding="utf-8"))
    caps = {os.path.basename(f)[:-5]: json.load(open(f, encoding="utf-8")) for f in glob.glob(os.path.join(a.capture, "*.json"))}
    for c in caps.values():
        d = c["response"].get("data")
        if isinstance(d, dict) and "token" in d:
            d["token"] = "<sanctum-token-from-login>"
        if c["request"].get("body") and "password" in c["request"]["body"]:
            c["request"]["body"]["password"] = "<password>"
    os.makedirs(a.out, exist_ok=True)
    put = lambda n, t: open(os.path.join(a.out, n), "w", encoding="utf-8").write(t)  # noqa: E731
    put("APP-SCREEN-INVENTORY.md", inventory(spec))
    put("NAVIGATION-FLOW.md", navigation())
    put("SCREEN-TO-API-MAPPING.md", mapping(spec))
    put("SCREEN-API-MATRIX.csv", matrix_csv(spec))
    put("API-MASTER-INVENTORY.md", api_index(spec))
    put("API-REQUEST-RESPONSE-EXAMPLES.md", examples(caps))
    code, structs, roots = swift(spec)
    put("EnglandOrdersModels.swift", code)
    put("IOS-DATA-MODELS.md", models_md(structs, roots))
    miss = swift_coverage(caps, spec, structs, roots)
    print(f"screens={len(SCREENS)} rows={len(matrix_rows(spec))} swift_structs={len(structs)} swift_missing={miss}")


if __name__ == "__main__":
    main()

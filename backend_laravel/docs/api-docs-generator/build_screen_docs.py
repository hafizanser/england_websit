#!/usr/bin/env python3
"""
England Orders API docs — screen-oriented build (27 Nov 2026, iOS handoff).

Runs the route-level generator (build_docs.py, one source of truth for every endpoint) and then:
  * groups every England Orders app endpoint under the app screen(s) that call it (tags "EO-03 · Orders home" …),
    with x-screens on each operation;
  * replaces the hand-written app examples with ACTUAL responses captured by
    tests/Feature/ScreenApiContractTest.php (SCREEN_API_CAPTURE=<dir>) — TEST records only, no real data;
  * documents the server-side Yesterday / previous-week lists (tab=yesterday, counts.yesterday, meta.ranges);
  * builds the Postman collection with one folder per screen, in the order a user meets them.

    python3 build_screen_docs.py --capture /tmp/cap --out ./out
"""
import argparse
import copy
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_docs as bd  # noqa: E402

VERSION = "2026.11.27"
bd.VERSION = VERSION

# ------------------------------------------------------------------------------------------------
# The app's screens (mobile-app/src, audited 27 Nov 2026). ids are referenced by the handoff docs.
# ------------------------------------------------------------------------------------------------
SCREENS = [
    ("EO-01", "Splash / session restore", "(app start)", "Restores the saved token and checks it; 401 → EO-02 with the session-expired notice."),
    ("EO-02", "Login", "(no token)", "Username + password sign-in (admin-role accounts only)."),
    ("EO-03", "Orders home (Today / Yesterday / Previous / All)", "/?tab=today|yesterday|previous|all&q=…",
     "Header (refresh, settings gear with unread dot), search, bottom tab bar with server counts, order/invoice cards, "
     "infinite scroll, 60 s auto-refresh, ERP-offline notice."),
    ("EO-04", "Filter sheet", "/ (bottom sheet)", "Delivery-date quick chips and from/to, Builty, origin and status filters — all applied by the server."),
    ("EO-05", "Website order detail", "/orders/:id", "Status band, customer, products, delivery, Builty tiles, ERP link section, note, history."),
    ("EO-06", "ERP sale detail", "/erp-sales/:id", "Same layout for an ERP invoice: England lines only, whole-invoice total flag, payment badge, ERP fields."),
    ("EO-07", "Delivery edit sheet", "/orders/:id · /erp-sales/:id (bottom sheet)", "Delivery date, Pandi and Adda; unsaved-changes guard."),
    ("EO-08", "Builty viewer", "/orders/:id/builty · /erp-sales/:id/builty", "Front/back photo, zoom, download, replace, WhatsApp share."),
    ("EO-09", "Builty upload", "/orders/:id/builty/upload · /erp-sales/:id/builty/upload", "Camera or gallery, front first then back, progress, retry."),
    ("EO-10", "ERP invoice link", "/orders/:id/erp-link", "Search ERP invoices, confirm by typing the invoice number, link / unlink (website orders only)."),
    ("EO-11", "Settings", "/settings", "Account, notifications (with unread badge), theme, logout."),
    ("EO-12", "My account", "/account", "Username and role from the server, app version, England phones, server, logout."),
    ("EO-13", "Notifications", "/notifications", "Inbox, open target order, mark one / all read."),
    ("EO-14", "Builty share sheet", "(sheet on EO-08)", "Previews photos + order text, then the phone's share list (WhatsApp)."),
    ("EO-15", "Dialogs & toasts", "(overlays)", "Call confirm, logout confirm, ERP unlink confirm, unsaved changes, discard photo."),
    ("EO-16", "Push registration & push tap", "(background)", "Registers the FCM token; a tapped push marks its inbox row read and opens its route."),
    ("EO-17", "Camera capture restore", "(Android background)", "If Android kills the app during the camera, the photo is reattached on EO-09 — no extra API."),
]
SCREEN_NAME = {s[0]: s[1] for s in SCREENS}

# endpoint (METHOD path) → screens that call it. Endpoints marked * are available to the app but not called by any
# screen today (server automation / support use) — documented, never required for a screen.
USE = {
    "POST /app/auth/login": ["EO-02"],
    "GET /app/auth/me": ["EO-01", "EO-11", "EO-12"],
    "POST /app/auth/logout": ["EO-11", "EO-12", "EO-15"],
    "GET /app/orders": ["EO-03", "EO-04"],
    "GET /app/notifications": ["EO-03", "EO-11", "EO-13"],
    "POST /app/notifications/{id}/read": ["EO-13", "EO-16"],
    "POST /app/notifications/read-all": ["EO-13"],
    "GET /app/orders/{id}": ["EO-05", "EO-08", "EO-09", "EO-14"],
    "GET /app/erp-sales/{id}": ["EO-06", "EO-08", "EO-09", "EO-14"],
    "PATCH /app/orders/{id}/delivery": ["EO-07"],
    "PATCH /app/erp-sales/{id}/delivery": ["EO-07"],
    "GET /app/orders/{id}/builty": ["EO-08"],
    "GET /app/erp-sales/{id}/builty": ["EO-08"],
    "GET /app/orders/{id}/builty/{side}/image": ["EO-05", "EO-08", "EO-14"],
    "GET /app/erp-sales/{id}/builty/{side}/image": ["EO-06", "EO-08", "EO-14"],
    "POST /app/orders/{id}/builty/{side}": ["EO-09"],
    "POST /app/erp-sales/{id}/builty/{side}": ["EO-09"],
    "GET /app/orders/{id}/erp-link": ["EO-10"],
    "POST /app/orders/{id}/erp-link": ["EO-10"],
    "DELETE /app/orders/{id}/erp-link": ["EO-10", "EO-15"],
    "POST /app/devices": ["EO-16"],
    "POST /app/devices/unregister": ["EO-11", "EO-12", "EO-16"],
    "POST /app/erp-sales/sync": ["*"],
    "GET /app/orders/{id}/erp-sync": ["*"],
    "POST /app/orders/{id}/erp-sync/retry": ["*"],
    "GET /app/erp-sales/{id}/erp-sync": ["*"],
    "POST /app/erp-sales/{id}/erp-sync/retry": ["*"],
    "POST /app/orders/{id}/slip": ["legacy"],
    "GET /app/orders/{id}/slip": ["legacy"],
}
AUX_TAG = "England Orders App · Support (not called by a screen)"
LEGACY_TAG = "England Orders App · Legacy (APK 1.1.x only)"

# captured response name → (METHOD path, status)
CAPTURE_FOR = {
    "POST /app/auth/login": ["EO-02_login", "EO-02_login_invalid", "EO-02_login_validation"],
    "GET /app/auth/me": ["EO-01_me", "EO-01_me_unauthenticated"],
    "POST /app/auth/logout": ["EO-12_logout"],
    "GET /app/orders": ["EO-03_orders_today", "EO-03_orders_yesterday", "EO-03_orders_previous", "EO-03_orders_all",
                        "EO-03_orders_all_page2", "EO-03_orders_search", "EO-04_orders_filtered", "EO-03_orders_empty", "EO-01_after_logout"],
    "GET /app/orders/{id}": ["EO-05_order_detail", "EO-05_order_not_found"],
    "GET /app/erp-sales/{id}": ["EO-06_erp_sale_detail"],
    "PATCH /app/orders/{id}/delivery": ["EO-07_delivery_save", "EO-07_delivery_validation", "EO-07_delivery_mismatch"],
    "PATCH /app/erp-sales/{id}/delivery": ["EO-07_erp_delivery_save"],
    "GET /app/orders/{id}/builty": ["EO-08_builty"],
    "GET /app/erp-sales/{id}/builty": ["EO-08_erp_builty"],
    "POST /app/orders/{id}/builty/{side}": ["EO-09_builty_upload_front", "EO-09_builty_upload_back", "EO-09_builty_upload_missing"],
    "POST /app/erp-sales/{id}/builty/{side}": ["EO-09_erp_builty_upload_front"],
    "GET /app/orders/{id}/erp-link": ["EO-10_erp_link"],
    "POST /app/orders/{id}/erp-link": ["EO-10_erp_link_create", "EO-10_erp_link_mismatch"],
    "DELETE /app/orders/{id}/erp-link": ["EO-10_erp_link_delete"],
    "GET /app/orders/{id}/erp-sync": ["EO-10_erp_sync_status"],
    "POST /app/orders/{id}/erp-sync/retry": ["EO-10_erp_sync_retry"],
    "GET /app/erp-sales/{id}/erp-sync": ["EO-06_erp_sale_sync_status"],
    "POST /app/erp-sales/sync": ["EO-03_erp_sync"],
    "GET /app/notifications": ["EO-13_notifications"],
    "POST /app/notifications/{id}/read": ["EO-13_notification_read", "EO-13_notification_not_found"],
    "POST /app/notifications/read-all": ["EO-13_notifications_read_all"],
    "POST /app/devices": ["EO-16_device_register", "EO-16_device_register_validation"],
    "POST /app/devices/unregister": ["EO-16_device_unregister"],
}


def tag_of(sid):
    return f"{sid} · {SCREEN_NAME[sid]}"


def patch_endpoints():
    """Route-level corrections for what the 27 Nov backend answers (server-side Yesterday / previous-week lists)."""
    for e in bd.E:
        k = e["method"] + " " + e["path"]
        if k == "GET /app/orders":
            for p in e["params"]:
                if p["name"] == "tab":
                    p["schema"]["enum"] = ["today", "yesterday", "previous", "all", "tomorrow"]
                    p["description"] = (
                        "Date list, by ORDER date in Pakistan time (website: placed_at; ERP: invoice date). "
                        "`today`, `yesterday`, `previous` = the previous calendar week Monday–Sunday, `all` = no date "
                        "condition. `tomorrow` is kept only for Android builds ≤ 1.7.0 — iOS must not use it. "
                        "Unknown values fall back to `today`. The exact dates of every list are in `meta.ranges`; never "
                        "compute them from the phone's clock.")
            sch = e["ok"][0]["properties"]["data"]["properties"]
            sch["counts"] = {"type": "object", "description": "Total of every list for the SAME q/filters (independent of `tab`).",
                             "properties": {k2: {"type": "integer"} for k2 in ["today", "yesterday", "previous", "all", "tomorrow"]}}
            bd.S["DateRange"] = {"type": "object", "nullable": True, "description": "Inclusive business-day range (Pakistan).",
                                 "properties": {"from": {"type": "string", "format": "date"}, "to": {"type": "string", "format": "date"}}}
            rng = bd.ref("DateRange")
            sch["meta"]["properties"]["ranges"] = {
                "type": "object", "description": "Inclusive business-day range of each list (`all` = null).",
                "properties": {k2: rng for k2 in ["today", "yesterday", "previous", "all", "tomorrow"]}}
            e["description"] = (
                "**The Orders home screen in one call.** Combined, paginated list of England website orders and Accountrix "
                "ERP invoices (read-only copies) for one tab, plus `counts` for all four tab badges, `meta` (paging, "
                "business `today`, each tab's `ranges`) and `sources.erp` (show the ERP-offline notice when "
                "`enabled && ok === false`). May run a throttled ERP sync first (never fails the request). ERP cards "
                "carry `payment` (the ERP's own status of that whole invoice — show the status badge only, never the "
                "amounts: the app shows no prices). Sorted newest first. An empty list is a 200 with `orders: []`.")
        if k == "POST /app/erp-sales/sync":
            summ = e["ok"][0]["properties"]["data"]["properties"]["summary"]["properties"]
            summ["reconciled"] = {"type": "boolean", "description": "True when this run also re-checked the ERP's id list."}
            summ["builty_linked"] = {"type": "integer"}
            summ["payments"] = {"type": "object", "description": "ERP payment-status check of this run.", "properties": {
                "checked": {"type": "integer"}, "changed": {"type": "integer"}, "requests": {"type": "integer"},
                "skipped": {"type": "string", "nullable": True, "example": "not_due"}}}
        if k == "GET /app/erp-sales/{id}":
            e["description"] = (
                "ERP invoice detail. `items` are the England lines only; `erp.other_company_lines` > 0 means the invoice "
                "also has other companies' lines (show the mixed-invoice note). `total` / `total_scope: whole_invoice` "
                "is the WHOLE invoice — do not show it as a price. `payment` as on the list card.")
    bd.S["OrderLine"]["properties"].update({
        "urdu_name": {"type": "string", "nullable": True, "description": "ERP lines only."},
        "qty_text": {"type": "string", "description": "ERP lines only, e.g. `2 CTN + 5 PCS`."},
        "bonus": {"type": "string", "nullable": True, "description": "ERP lines only, e.g. `3 PCS`."},
        "type": {"type": "string", "description": "ERP lines only (`sale`)."}})


def load_captures(d):
    """Captured responses, with anything credential-shaped replaced (test values, but they must not look reusable)."""
    out = {}
    for f in glob.glob(os.path.join(d, "*.json")):
        c = json.load(open(f, encoding="utf-8"))
        data = c["response"].get("data") or {}
        if isinstance(data, dict) and "token" in data:
            data["token"] = "<sanctum-token-from-login>"
        if c["request"].get("body") and "password" in c["request"]["body"]:
            c["request"]["body"] = None  # the request example keeps the {{app_password}} variable
        out[os.path.basename(f)[:-5]] = c
    return out


def apply_screens(spec, caps):
    used_caps = set()
    for path, ops in spec["paths"].items():
        for m, o in ops.items():
            k = m.upper() + " " + path
            if not path.startswith("/app/"):
                continue
            use = USE.get(k)
            if use is None:
                raise SystemExit(f"app endpoint without a screen mapping: {k}")
            if use == ["*"]:
                o["tags"] = [AUX_TAG]
                o["x-screens"] = []
                o["description"] = ("**Not called by any app screen today** (the server runs it automatically, or it is a "
                                    "support tool). Safe to ignore when building screens.\n\n" + o["description"])
            elif use == ["legacy"]:
                o["tags"] = [LEGACY_TAG]
                o["x-screens"] = []
                o["deprecated"] = True
            else:
                o["tags"] = [tag_of(s) for s in use]
                o["x-screens"] = use
                o["description"] = ("**Screens:** " + ", ".join(f"{s} {SCREEN_NAME[s]}" for s in use) + "\n\n" + o["description"])
            o["description"] = o["description"].replace(" — used by the England Orders Android app.", " — used by the England Orders app (Android today, iOS next).")
            # actual responses as examples
            for name in CAPTURE_FOR.get(k, []):
                c = caps.get(name)
                if not c:
                    raise SystemExit(f"missing capture {name}")
                used_caps.add(name)
                st = str(c["status"])
                r = o["responses"].setdefault(st, {"description": "Error." if c["status"] >= 400 else "Success.",
                                                   "content": {"application/json": {"schema": bd.ref("AppError")}}})
                js = r.setdefault("content", {}).setdefault("application/json", {"schema": bd.ref("AppError")})
                exs = js.setdefault("examples", {})
                if "example" in js:
                    js.pop("example")  # hand-written example replaced by real responses
                for ck in [x for x in exs if x.startswith("case")]:
                    exs.pop(ck)
                req = c["request"]
                summary = f"{name} — {req['method']} {req['path']}"
                exs[name] = {"summary": summary[:140], "value": c["response"]}
                if c["request"].get("body") and o.get("requestBody") and c["status"] < 400:
                    ct = "multipart/form-data" if req.get("multipart") else "application/json"
                    rb = o["requestBody"]["content"].get(ct)
                    if rb is not None and ct == "application/json":
                        rb.pop("example", None)
                        rb.setdefault("examples", {})[name] = {"value": req["body"]}
    missing = set(caps) - used_caps
    if missing:
        raise SystemExit("captures not used: " + ", ".join(sorted(missing)))

    # tags: screens in order, then support/legacy, then the website/admin modules as before
    app_tags = [{"name": tag_of(s), "description": f"**Route:** `{r}` — {d}"} for s, n, r, d in SCREENS
                if any(tag_of(s) in o.get("tags", []) for ops in spec["paths"].values() for o in ops.values())]
    no_api = [s for s, *_ in SCREENS if not any(tag_of(s) in o.get("tags", []) for ops in spec["paths"].values() for o in ops.values())]
    other = [t for t in spec["tags"] if not t["name"].startswith(bd.APPT)]
    spec["tags"] = app_tags + [{"name": AUX_TAG, "description": "Available to the app, called by no screen."},
                               {"name": LEGACY_TAG, "description": "Old Android builds only. iOS must not use these."}] + other
    spec["x-tagGroups"] = [
        {"name": "England Orders app — by screen", "tags": [t["name"] for t in app_tags] + [AUX_TAG, LEGACY_TAG]},
        {"name": "Website, customer and admin", "tags": [t["name"] for t in other]}]
    spec["x-screens"] = [{"id": s, "name": n, "route": r, "summary": d,
                          "endpoints": sorted(k for k, v in USE.items() if s in v)} for s, n, r, d in SCREENS]
    info = spec["info"]
    info["version"] = VERSION
    info["description"] = info["description"].replace(
        "on 24 Nov 2026.", "on 24 Nov 2026; England Orders app endpoints regrouped by app screen and their examples "
        "replaced by actual responses (TEST records) on 27 Nov 2026.")
    info["description"] += (
        "\n\n### England Orders app — screen by screen\n"
        "Each app endpoint is tagged with the screen(s) that call it (EO-01 … EO-17, see `x-screens` on the operation and "
        "the root `x-screens` list). Screens without an API of their own: " + ", ".join(f"{s} {SCREEN_NAME[s]}" for s in no_api) +
        ". The full screen inventory, navigation flow and screen-to-endpoint mapping are in the iOS handoff package "
        "(`backend_laravel/docs/ios-developer-handoff/`). Every app example below is an actual response of this backend "
        "for TEST records (tests/Feature/ScreenApiContractTest.php).")
    return no_api


ACCEPT = {  # statuses a request may answer on a fresh test database (documented responses, not failures)
    "POST /app/erp-sales/sync": [200, 502, 503],
    "POST /app/orders/{id}/erp-sync/retry": [200, 409, 503],
    "POST /app/erp-sales/{id}/erp-sync/retry": [200, 409, 503],
    "POST /app/orders/{id}/erp-link": [200, 201],
}


def fix_request(k, it):
    """Postman request details that make the screen folders runnable end to end."""
    it["_key"] = k
    req = it["request"]
    ev = it.setdefault("event", [{"listen": "test", "script": {"type": "text/javascript", "exec": []}}])
    ex = ev[0]["script"]["exec"]
    if k in ACCEPT:
        ex[:] = [l for l in ex if not l.startswith('pm.test("Status is')]
        ex.insert(0, f'pm.test("Status is one of {ACCEPT[k]}", function () {{ pm.expect({ACCEPT[k]}).to.include(pm.response.code); }});')
        ex[:] = [l.replace('pm.expect(j).to.have.property("error", false); ', '') for l in ex]
    if k in ("GET /app/orders/{id}/builty", "GET /app/erp-sales/{id}/builty"):
        var = "erp_builty_front_url" if "erp-sales" in k else "builty_front_url"
        ex.append(f'if (pm.response.code === 200) {{ const b = pm.response.json().data.builty; if (b.front && b.front.url) {{ pm.environment.set("{var}", b.front.url); }} }}')
    if k.endswith("/builty/{side}/image"):
        var = "erp_builty_front_url" if "erp-sales" in k else "builty_front_url"
        req["url"] = "{{" + var + "}}"
        req["description"] = ("Signed URL from the Builty response (`builty.front.url`), stored by the Builty request's test script. "
                              "No Authorization header. Valid 30 minutes.\n\n") + req.get("description", "")
        req.pop("auth", None)
        req["auth"] = {"type": "noauth"}
    if req.get("body", {}).get("mode") == "formdata":
        for f in req["body"]["formdata"]:
            if f.get("type") == "file":
                f["src"] = "builty-sample.jpg"
    if k == "POST /app/orders/{id}/erp-link":
        req["body"]["raw"] = json.dumps({"order_code": "{{order_code}}", "erp_sale": "{{erp_sale_id}}", "invoice_no": "{{erp_invoice_no}}"}, indent=2)
        req["body"]["raw"] = req["body"]["raw"].replace('"{{erp_sale_id}}"', "{{erp_sale_id}}")
    if k == "GET /app/notifications":
        ex.append('if (pm.response.code === 200) { const n = pm.response.json().data.notifications || []; if (n[0]) { pm.environment.set("notification_id", String(n[0].id)); } }')
    if k == "POST /app/notifications/{id}/read":
        for v in req["url"].get("variable", []):
            if v["key"] == "id":
                v["value"] = "{{notification_id}}"
    if k == "POST /app/devices":
        req["body"]["raw"] = req["body"]["raw"].replace("{{fcm_token}}", "{{fcm_token}}")


def screen_postman(spec, coll):
    """Replace the app folder with one folder per screen (requests in the order a screen makes them)."""
    by_key = {}

    def walk(items):
        for it in items:
            if "item" in it:
                walk(it["item"])
            elif "request" in it:
                m = it["request"]["method"]
                p = "/" + "/".join(s if not s.startswith(":") else "{" + s[1:] + "}" for s in it["request"]["url"]["path"])
                by_key[m + " " + p] = it
    walk(coll["item"])
    caps_by_key = CAPTURE_FOR
    # Run order: sign in first, sign out last (logout revokes the token every later request needs).
    run_order = ["EO-02", "EO-01", "EO-03", "EO-04", "EO-05", "EO-06", "EO-07", "EO-09", "EO-08"] + \
        [x[0] for x in SCREENS if x[0] not in ("EO-01", "EO-02", "EO-03", "EO-04", "EO-05", "EO-06", "EO-07", "EO-08", "EO-09")]
    run_last = {"POST /app/auth/logout"}
    only_in = {"POST /app/devices/unregister": "EO-16",  # also called by logout on EO-11/EO-12
               "GET /app/orders/{id}/builty/{side}/image": "EO-08", "GET /app/erp-sales/{id}/builty/{side}/image": "EO-08"}  # also called by logout on EO-11/EO-12; run once, after register
    folders = []
    for sid in run_order:
        s, n, r, d = next(x for x in SCREENS if x[0] == sid)
        reqs = []
        for k, v in USE.items():
            if s in v and k in by_key and k not in run_last and only_in.get(k, s) == s:
                it = copy.deepcopy(by_key[k])
                it["name"] = it["name"].split(" — ")[0] + " — " + spec["paths"][k.split(" ", 1)[1]][k.split(" ", 1)[0].lower()]["summary"]
                fix_request(k, it)
                reqs.append(it)
        also = sorted(k for k, v in USE.items() if s in v and (k in run_last or only_in.get(k, s) != s))
        folders.append({"name": f"{s} · {n}", "description": f"**Route:** `{r}`\n\n{d}"
                        + ("" if reqs or also else "\n\nNo API of its own.")
                        + ("\n\nAlso calls (in another folder of this collection): " + ", ".join(f"`{a}`" for a in also) if also else ""),
                        "item": reqs})
    aux = []
    for k, v in USE.items():
        if v == ["*"] and k in by_key:
            it = copy.deepcopy(by_key[k])
            fix_request(k, it)
            aux.append(it)
    folders.append({"name": AUX_TAG, "item": aux})
    last = copy.deepcopy(by_key["POST /app/auth/logout"])
    fix_request("POST /app/auth/logout", last)
    folders.append({"name": "Sign out (run last) · EO-11 / EO-12", "description": "Revokes `app_token`; every app request after it answers 401.", "item": [last]})
    # real responses as Postman examples
    for f in folders:
        for it in f["item"]:
            k = it.pop("_key")
            o = spec["paths"][k.split(" ", 1)[1]][k.split(" ", 1)[0].lower()]
            ex = []
            for st, resp in o["responses"].items():
                for name, e in resp.get("content", {}).get("application/json", {}).get("examples", {}).items():
                    if name in caps_by_key.get(k, []):
                        ex.append({"name": f"{st} {name}", "originalRequest": {kk: vv for kk, vv in it["request"].items() if kk != "description"},
                                   "status": "OK" if int(st) < 400 else "Error", "code": int(st), "_postman_previewlanguage": "json",
                                   "header": [{"key": "Content-Type", "value": "application/json"}],
                                   "body": json.dumps(e["value"], indent=2, ensure_ascii=False)})
            if ex:
                it["response"] = ex
    rest = [i for i in coll["item"] if not i["name"].startswith(bd.APPT)]
    coll["item"] = [{"name": "England Orders App — by screen (iOS)", "description":
                     "One folder per app screen. Run EO-02 Login first: its test script stores `app_token`; EO-03 stores "
                     "`order_id` / `erp_sale_id` from the first cards.", "item": folders}] + rest
    coll["info"]["version"] = VERSION
    return coll


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--capture", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    patch_endpoints()
    spec = bd.clean(bd.build_openapi())
    caps = load_captures(a.capture)
    no_api = apply_screens(spec, caps)
    coll = screen_postman(spec, bd.build_postman(spec))
    w = lambda n, s: open(os.path.join(a.out, n), "w", encoding="utf-8").write(s)  # noqa: E731
    w("openapi.json", json.dumps(spec, indent=2, ensure_ascii=False) + "\n")
    w("openapi.yaml", bd.to_yaml(spec) + "\n")
    w("england-orders-api.postman_collection.json", json.dumps(coll, indent=2, ensure_ascii=False) + "\n")
    envs = bd.build_envs()
    for env in envs.values():
        env["values"] += [{"key": k, "value": "", "type": "default", "enabled": True}
                          for k in ("notification_id", "builty_front_url", "erp_builty_front_url")]
    for k, env in envs.items():
        w(f"england-orders-{k}.postman_environment.json", json.dumps(env, indent=2, ensure_ascii=False) + "\n")
    w("screens.json", json.dumps(spec["x-screens"], indent=2, ensure_ascii=False) + "\n")
    print(f"operations={len(bd.E)} paths={len(spec['paths'])} screens={len(SCREENS)} no_api={no_api}")


if __name__ == "__main__":
    main()

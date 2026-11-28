#!/usr/bin/env python3
"""
England Orders API documentation generator.

One source of truth (ENDPOINTS below) produces:
  openapi.json / openapi.yaml               OpenAPI 3.0.3 specification
  england-orders-api.postman_collection.json  Postman Collection v2.1
  england-orders-production.postman_environment.json
  england-orders-local.postman_environment.json

Every endpoint here was written from the Laravel code that runs on the live server (routes/api.php,
the controllers, repositories and middleware), checked against `php artisan route:list --json` on
production on 24 Nov 2026. When a route is added or changed, edit ENDPOINTS and run:

    python3 build_docs.py --out ../public-docs

No secrets live here: tokens, PINs and passwords are Postman variables with empty values.
"""
import argparse
import copy
import json
import os
import re

SERVER_PROD = "https://englandwaly.com/api"
SERVER_LOCAL = "http://127.0.0.1:8000"
VERSION = "2026.11.24"

# ---------------------------------------------------------------------------------------------
# Reusable schemas
# ---------------------------------------------------------------------------------------------
S = {}

S["SiteOk"] = {"type": "object", "required": ["ok"], "properties": {"ok": {"type": "boolean", "example": True}},
               "additionalProperties": True,
               "description": "Website / admin envelope: `ok: true` plus the endpoint's own keys."}
S["SiteError"] = {"type": "object", "required": ["ok", "error"], "properties": {
    "ok": {"type": "boolean", "example": False},
    "error": {"type": "string", "example": "Admin authentication required"},
    "fields": {"type": "object", "additionalProperties": {"type": "string"},
               "description": "Per-field messages on 422 validation errors."}}}
S["AppError"] = {"type": "object", "required": ["error", "message", "code", "data"], "properties": {
    "error": {"type": "boolean", "example": True},
    "message": {"type": "string", "example": "Your session has ended. Sign in again."},
    "code": {"type": "integer", "example": 401},
    "data": {"type": "object", "required": ["reason"], "properties": {
        "reason": {"type": "string", "description": "Machine-readable reason.", "enum": [
            "unauthenticated", "invalid_credentials", "validation_failed", "order_not_found", "order_mismatch",
            "not_found", "image_not_found", "image_replaced", "link_expired", "image_invalid", "image_too_large",
            "storage_failed", "server_error", "erp_not_configured", "erp_unreachable", "not_linked", "sale_not_found",
            "invoice_mismatch", "order_linked", "sale_linked", "rate_limited", "method_not_allowed", "request_failed"]},
        "fields": {"type": "object", "additionalProperties": {"type": "string"}}},
        "additionalProperties": True}}}
S["AppUser"] = {"type": "object", "properties": {"id": {"type": "integer", "example": 1},
                "username": {"type": "string", "example": "staff_user"}, "role": {"type": "string", "example": "admin"}}}
S["Customer"] = {"type": "object", "properties": {
    "name": {"type": "string"}, "phone": {"type": "string"}, "city": {"type": "string"},
    "address": {"type": "string", "description": "Detail only."}}}
S["OrderLine"] = {"type": "object", "properties": {"id": {"type": "integer"}, "name": {"type": "string"},
                  "sub": {"type": "string"}, "unit": {"type": "string"}, "qty": {"type": "integer"}}}
S["BuiltySideSummary"] = {"type": "object", "properties": {"uploaded": {"type": "boolean"},
                          "uploaded_at": {"type": "string", "format": "date-time", "nullable": True}}}
S["BuiltySummary"] = {"type": "object", "properties": {
    "front": {"$ref": "#/components/schemas/BuiltySideSummary"},
    "back": {"$ref": "#/components/schemas/BuiltySideSummary"},
    "uploaded_count": {"type": "integer", "minimum": 0, "maximum": 2},
    "complete": {"type": "boolean", "description": "True when the FRONT is uploaded (the back is optional)."}}}
S["BuiltySide"] = {"type": "object", "properties": {
    "uploaded": {"type": "boolean"},
    "path": {"type": "string", "description": "Relative temporary signed URL (30 min) to the image bytes."},
    "url": {"type": "string", "format": "uri", "description": "Absolute temporary signed URL (30 min)."},
    "url_expires_at": {"type": "string", "format": "date-time"},
    "mime": {"type": "string", "enum": ["image/jpeg", "image/png", "image/webp"]},
    "size": {"type": "integer"}, "width": {"type": "integer"}, "height": {"type": "integer"},
    "sha256": {"type": "string"}, "uploaded_at": {"type": "string", "format": "date-time", "nullable": True}},
    "description": "When `uploaded` is false, no other key is present."}
S["BuiltyInfo"] = {"type": "object", "properties": {
    "front": {"$ref": "#/components/schemas/BuiltySide"}, "back": {"$ref": "#/components/schemas/BuiltySide"},
    "uploaded_count": {"type": "integer"}, "complete": {"type": "boolean"}}}
S["Payment"] = {"type": "object", "nullable": True,
                "description": "ERP invoices only, read from the ERP's own receipts. null when not known yet.",
                "properties": {"status": {"type": "string", "enum": ["paid", "partial", "unpaid"]},
                               "amount": {"type": "number"}, "paid": {"type": "number"}, "remaining": {"type": "number"},
                               "scope": {"type": "string", "enum": ["whole_invoice"]},
                               "source": {"type": "string", "enum": ["erp"]},
                               "checked_at": {"type": "string", "format": "date-time", "nullable": True}}}
S["OrderCard"] = {"type": "object", "properties": {
    "id": {"type": "integer"}, "key": {"type": "string", "example": "erp-67"},
    "origin": {"type": "string", "enum": ["website", "erp"]}, "code": {"type": "string"},
    "status": {"type": "string"}, "source": {"type": "string"},
    "placed_at": {"type": "string", "format": "date-time", "nullable": True},
    "order_date": {"type": "string", "format": "date", "nullable": True},
    "delivery_date": {"type": "string", "format": "date", "nullable": True},
    "effective_date": {"type": "string", "format": "date", "nullable": True},
    "customer": {"$ref": "#/components/schemas/Customer"},
    "pandi_name": {"type": "string", "nullable": True}, "adda_name": {"type": "string", "nullable": True},
    "items": {"type": "array", "items": {"$ref": "#/components/schemas/OrderLine"}},
    "items_count": {"type": "integer"}, "builty": {"$ref": "#/components/schemas/BuiltySummary"},
    "payment": {"$ref": "#/components/schemas/Payment"}}}
S["ErpLinkStatus"] = {"type": "object", "nullable": True, "properties": {
    "erp_sale": {"type": "integer"}, "invoice_no": {"type": "string"},
    "customer_name": {"type": "string", "nullable": True}, "total": {"type": "number", "nullable": True},
    "sale_date": {"type": "string", "format": "date", "nullable": True},
    "linked_at": {"type": "string", "format": "date-time", "nullable": True},
    "erp_unavailable": {"type": "boolean"},
    "sync": {"type": "object", "properties": {
        "front": {"type": "string", "enum": ["none", "erp_own", "sent", "failed", "pending"]},
        "back": {"type": "string", "enum": ["none", "erp_own", "sent", "failed", "pending"]}}},
    "sync_error": {"type": "string", "nullable": True}}}
S["OrderDetail"] = {"allOf": [{"$ref": "#/components/schemas/OrderCard"}, {"type": "object", "properties": {
    "today": {"type": "string", "format": "date"}, "total": {"type": "number"},
    "total_scope": {"type": "string", "enum": ["order", "whole_invoice"]},
    "note": {"type": "string", "nullable": True}, "builty": {"$ref": "#/components/schemas/BuiltyInfo"},
    "erp_link": {"$ref": "#/components/schemas/ErpLinkStatus"},
    "erp": {"type": "object", "description": "ERP invoices only.", "properties": {
        "sale_id": {"type": "integer"}, "invoice_no": {"type": "string"}, "offline_no": {"type": "string", "nullable": True},
        "vehicle": {"type": "string", "nullable": True}, "remarks": {"type": "string", "nullable": True},
        "pandi_name": {"type": "string", "nullable": True}, "pandi_phone": {"type": "string", "nullable": True},
        "adda_name": {"type": "string", "nullable": True}, "synced_at": {"type": "string", "format": "date-time", "nullable": True},
        "other_company_lines": {"type": "integer"}}},
    "pandi_from_erp": {"type": "boolean", "description": "ERP invoices only."},
    "adda_from_erp": {"type": "boolean", "description": "ERP invoices only."},
    "history": {"type": "array", "items": {"type": "object", "properties": {
        "status": {"type": "string"}, "note": {"type": "string", "nullable": True},
        "at": {"type": "string", "format": "date-time", "nullable": True}}}}}}]}
S["ErpSourceStatus"] = {"type": "object", "properties": {
    "enabled": {"type": "boolean"}, "last_success_at": {"type": "string", "format": "date-time", "nullable": True},
    "last_attempt_at": {"type": "string", "format": "date-time", "nullable": True}, "ok": {"type": "boolean"},
    "error": {"type": "string", "nullable": True, "enum": ["erp_unreachable", None]}}}
S["SyncState"] = {"type": "object", "properties": {
    "origin": {"type": "string", "enum": ["website", "erp"]}, "linked": {"type": "boolean"},
    "invoice_no": {"type": "string", "nullable": True}, "enabled": {"type": "boolean"},
    "state": {"type": "string", "enum": ["not_linked", "error", "syncing", "synced"]},
    "sides": {"type": "object", "additionalProperties": {"type": "object", "properties": {
        "state": {"type": "string", "enum": ["none", "not_linked", "sent", "failed", "pending"]},
        "current_sent": {"type": "boolean"}, "photos_kept": {"type": "integer"}}}},
    "last_error": {"type": "string", "nullable": True}}}
S["AppNotification"] = {"type": "object", "properties": {
    "id": {"type": "integer"}, "type": {"type": "string"}, "title": {"type": "string"}, "body": {"type": "string"},
    "route": {"type": "string"}, "read": {"type": "boolean"}, "createdAt": {"type": "string", "format": "date-time"}}}
S["Category"] = {"type": "object", "properties": {"id": {"type": "string"}, "name": {"type": "string"},
    "slug": {"type": "string"}, "seed": {"type": "string"}, "urdu": {"type": "string"},
    "image": {"type": "string", "nullable": True}, "items": {"type": "integer"}}}
S["Product"] = {"type": "object", "properties": {
    "id": {"type": "string"}, "name": {"type": "string"}, "sub": {"type": "string"}, "description": {"type": "string"},
    "category": {"type": "string"}, "category_id": {"type": "string"}, "categoryId": {"type": "string"},
    "image": {"type": "string"}, "images": {"type": "array", "items": {"type": "string"}},
    "video_url": {"type": "string", "nullable": True}, "video_poster": {"type": "string", "nullable": True},
    "seed": {"type": "string"}, "unit": {"type": "string"}, "units": {"type": "array", "items": {"type": "string"}},
    "unitOptions": {"type": "array", "items": {"type": "object", "properties": {
        "unit": {"type": "string"}, "label": {"type": "string"}, "price": {"type": "number"}, "retail": {"type": "number"}}}},
    "conversions": {"type": "object", "additionalProperties": {"type": "number"}},
    "wholesale": {"type": "number"}, "retail": {"type": "number"}, "mrp_piece": {"type": "number", "nullable": True},
    "rating": {"type": "number"}, "sold": {"type": "string"}, "badge": {"type": "string"},
    "stock": {"type": "number"}, "active": {"type": "integer"}}}
S["Offer"] = {"type": "object", "additionalProperties": True, "properties": {
    "id": {"type": "string"}, "slug": {"type": "string"}, "type": {"type": "string"}, "title": {"type": "string"},
    "description": {"type": "string"}, "save_label": {"type": "string"}, "code": {"type": "string", "nullable": True},
    "banner": {"type": "string", "nullable": True}, "productIds": {"type": "array", "items": {"type": "string"}},
    "config": {"type": "object", "additionalProperties": True},
    "mainProduct": {"$ref": "#/components/schemas/Product"}, "freeProduct": {"$ref": "#/components/schemas/Product"},
    "terms": {"type": "array", "items": {"type": "string"}}, "expiry": {"type": "string"},
    "featured": {"type": "string"}, "active": {"type": "integer"}}}
S["Review"] = {"type": "object", "properties": {
    "id": {"type": "integer"}, "product_id": {"type": "string"}, "product_name": {"type": "string"},
    "customer_name": {"type": "string"}, "customer_id": {"type": "integer", "nullable": True},
    "rating": {"type": "integer", "minimum": 1, "maximum": 5}, "comment": {"type": "string"},
    "status": {"type": "string"}, "created_at": {"type": "string"}}}
S["Blog"] = {"type": "object", "properties": {
    "id": {"type": "integer"}, "title": {"type": "string"}, "slug": {"type": "string"}, "content": {"type": "string"},
    "excerpt": {"type": "string"}, "image": {"type": "string", "nullable": True}, "image_url": {"type": "string", "nullable": True},
    "author": {"type": "string"}, "status": {"type": "string", "enum": ["published", "draft"]},
    "created_at": {"type": "string"}, "updated_at": {"type": "string"}}}
S["ShopCustomer"] = {"type": "object", "properties": {
    "id": {"type": "integer"}, "name": {"type": "string"}, "phone": {"type": "string"},
    "email": {"type": "string", "nullable": True}, "address": {"type": "string", "nullable": True},
    "city": {"type": "string", "nullable": True}, "created_at": {"type": "string", "nullable": True},
    "has_account": {"type": "boolean"}}}
S["CartRow"] = {"type": "object", "required": ["id"], "properties": {
    "id": {"type": "string", "description": "Product id."},
    "unit": {"type": "string", "description": "Unit key from the product's unitOptions (e.g. box, cotton, piece)."},
    "qty": {"type": "integer", "minimum": 1}}}
S["Totals"] = {"type": "object", "properties": {
    "count": {"type": "integer"}, "subtotal": {"type": "number"},
    "lines": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
    "discount": {"type": "number"}, "delivery": {"type": "number"}, "total": {"type": "number"},
    "savings": {"type": "number"},
    "codeStatus": {"type": "object", "nullable": True, "properties": {
        "ok": {"type": "boolean"}, "code": {"type": "string"}, "reason": {"type": "string"}}}}}
S["ShopOrder"] = {"type": "object", "additionalProperties": True,
                  "description": "Website order as returned by ShopOrderRepo::detail (items, totals, status history).",
                  "properties": {"id": {"type": "integer"}, "code": {"type": "string", "example": "ENG-1007"},
                                 "status": {"type": "string", "enum": ["pending", "confirmed", "packed", "shipped", "delivered", "cancelled"]},
                                 "placed_at": {"type": "string"}, "total": {"type": "number"},
                                 "items": {"type": "array", "items": {"type": "object", "additionalProperties": True}}}}
S["Deleted"] = {"type": "object", "properties": {"ok": {"type": "boolean", "example": True}, "deleted": {"type": "integer"}}}
S["Anything"] = {"type": "object", "additionalProperties": True}

def ref(name):
    return {"$ref": "#/components/schemas/" + name}

def site(props=None, required=None, example=None):
    """{ok:true, ...props} website/admin envelope."""
    p = {"ok": {"type": "boolean", "example": True}}
    p.update(props or {})
    sch = {"type": "object", "required": ["ok"] + (required or []), "properties": p}
    return sch, example

def app(data_props=None, message="OK", example_data=None):
    """{error:false, message, code, data} staff-app envelope."""
    sch = {"type": "object", "required": ["error", "message", "code", "data"], "properties": {
        "error": {"type": "boolean", "example": False},
        "message": {"type": "string", "example": message},
        "code": {"type": "integer", "example": 200},
        "data": {"type": "object", "properties": data_props or {}}}}
    ex = {"error": False, "message": message, "code": 200, "data": example_data if example_data is not None else {}}
    return sch, ex

# ---------------------------------------------------------------------------------------------
# Parameters
# ---------------------------------------------------------------------------------------------
def p_path(name, desc, typ="integer", enum=None, example=None):
    sch = {"type": typ}
    if enum:
        sch["enum"] = enum
    return {"name": name, "in": "path", "required": True, "description": desc, "schema": sch,
            **({"example": example} if example is not None else {})}

def p_query(name, desc, typ="string", enum=None, default=None, example=None, required=False, fmt=None):
    sch = {"type": typ}
    if enum:
        sch["enum"] = enum
    if default is not None:
        sch["default"] = default
    if fmt:
        sch["format"] = fmt
    out = {"name": name, "in": "query", "required": required, "description": desc, "schema": sch}
    if example is not None:
        out["example"] = example
    return out

ID = p_path("id", "Record id.", example=1)
SIDE = p_path("side", "Builty side.", typ="string", enum=["front", "back"], example="front")

# ---------------------------------------------------------------------------------------------
# Endpoint list
# auth: None | "app" | "admin" | "customer" | "customer_optional" | "signed"
# audience: "mobile" (England Orders app) | "storefront" | "customer" | "admin" | "system"
# ---------------------------------------------------------------------------------------------
E = []

def ep(method, path, tag, summary, description="", auth=None, audience="storefront", params=None, body=None,
       ok=None, ok_status=200, errors=None, used_by_app=False, notes=None, mw=None, safe=None):
    E.append(dict(method=method, path=path, tag=tag, summary=summary, description=description, auth=auth,
                  audience=audience, params=params or [], body=body, ok=ok, ok_status=ok_status,
                  errors=errors or [], used_by_app=used_by_app, mw=mw or [],
                  safe=(method == "GET") if safe is None else safe))

def json_body(props, required=None, example=None, desc=None):
    return {"content": "json", "schema": {"type": "object", "properties": props, "required": required or []},
            "example": example or {}, "description": desc}

def form_body(props, required=None, example=None, desc=None):
    return {"content": "form", "schema": {"type": "object", "properties": props, "required": required or []},
            "example": example or {}, "description": desc}

APP_401 = ("401", "Missing, invalid or non-admin bearer token.", "AppError",
           {"error": True, "message": "Your session has ended. Sign in again.", "code": 401, "data": {"reason": "unauthenticated"}})
APP_404 = ("404", "Order / ERP sale not found.", "AppError",
           {"error": True, "message": "Order not found.", "code": 404, "data": {"reason": "order_not_found"}})
APP_409 = ("409", "`order_code` does not match the order — nothing saved.", "AppError",
           {"error": True, "message": "This does not belong to order ENG-1007. Nothing was saved.", "code": 409, "data": {"reason": "order_mismatch"}})
APP_422 = ("422", "Validation failed.", "AppError",
           {"error": True, "message": "Please check the highlighted fields.", "code": 422,
            "data": {"reason": "validation_failed", "fields": {"field": "Message for this field."}}})
APP_429 = ("429", "Rate limit reached.", "AppError",
           {"error": True, "message": "Too many requests. Please wait a moment.", "code": 429, "data": {"reason": "rate_limited"}})
ADMIN_401 = ("401", "Missing or invalid admin token.", "SiteError", {"ok": False, "error": "Admin authentication required"})
CUST_401 = ("401", "Missing or invalid customer token.", "SiteError", {"ok": False, "error": "Login required"})
SITE_404 = ("404", "Record not found.", "SiteError", {"ok": False, "error": "Order nahi mila"})
SITE_422 = ("422", "Validation failed.", "SiteError",
            {"ok": False, "error": "Form mukammal karein", "fields": {"name": "Naam likhein (kam az kam 3 harf)."}})

# ---------------- System ----------------
ep("GET", "/up", "System", "Health check",
   "Laravel's built-in health route. Returns a small HTML page with status 200 when the application boots.",
   audience="system", ok=("html", None))
ep("GET", "/", "System", "API root (same as GET /categories)",
   "The API root answers with the storefront category list (cached for 15 s).",
   ok=site({"data": {"type": "array", "items": ref("Category")}}))
ep("GET", "/api", "System", "Legacy root alias (same as GET /categories)",
   "Kept for older clients that called `/api/api`. Same response as GET /categories.",
   ok=site({"data": {"type": "array", "items": ref("Category")}}))

# ---------------- Staff app (England Orders) ----------------
APPT = "England Orders App"
ep("POST", "/app/auth/login", APPT + " – Auth", "Sign in (staff)",
   "Signs an **admin-role** account into the England Orders app and returns a Sanctum bearer token. Any previous "
   "England Orders app token of the same account is revoked (one active app session per account). "
   "Rate limited to 10 requests per minute.",
   audience="mobile", used_by_app=True, mw=["throttle:10,1"], safe=False,
   body=json_body({"username": {"type": "string"}, "password": {"type": "string", "format": "password"}},
                  ["username", "password"], {"username": "{{app_username}}", "password": "{{app_password}}"}),
   ok=app({"token": {"type": "string"}, "user": ref("AppUser")}, "Signed in.",
          {"token": "1|<token>", "user": {"id": 1, "username": "staff_user", "role": "admin"}}),
   errors=[("401", "Wrong username/password, or the account is not an admin.", "AppError",
            {"error": True, "message": "Wrong username or password.", "code": 401, "data": {"reason": "invalid_credentials"}}),
           ("422", "Username or password missing.", "AppError",
            {"error": True, "message": "Enter your username and password.", "code": 422,
             "data": {"reason": "validation_failed", "fields": {"username": "Enter your username."}}}), APP_429])
ep("POST", "/app/auth/logout", APPT + " – Auth", "Sign out (staff)",
   "Revokes the current England Orders app token (if one is sent) and removes this sign-in's push devices. "
   "Always answers 200, even without a token.",
   audience="mobile", used_by_app=True, auth="app_optional",
   ok=app({"logged_out": {"type": "boolean"}}, "Signed out.", {"logged_out": True}))
ep("GET", "/app/auth/me", APPT + " – Auth", "Current staff user", auth="app", audience="mobile", used_by_app=True,
   ok=app({"user": ref("AppUser")}, "Signed-in user.", {"user": {"id": 1, "username": "staff_user", "role": "admin"}}),
   errors=[APP_401])

ORDER_FILTERS = [
    p_query("tab", "Date list. Lists follow the ORDER date (website: placed_at in the business timezone; ERP: invoice date). "
            "Unknown values fall back to `today`.", enum=["today", "tomorrow", "previous", "all"], default="today"),
    p_query("q", "Search customer name, order/invoice code or phone (phone matching ignores spaces, dashes and +)."),
    p_query("status", "Exact status filter (`all` or empty = no filter)."),
    p_query("origin", "Only website orders or only ERP invoices.", enum=["website", "erp"]),
    p_query("builty", "Builty filter. `uploaded`/`complete` = front uploaded; `pending` = no front; `partial` = back only.",
            enum=["uploaded", "complete", "pending", "partial"]),
    p_query("slip", "Legacy alias of `builty` (APK 1.1.x)."),
    p_query("from", "Inclusive start date (Y-m-d) — matches delivery date, else the order date.", fmt="date"),
    p_query("to", "Inclusive end date (Y-m-d).", fmt="date"),
    p_query("page", "Page number.", typ="integer", default=1),
    p_query("per_page", "Page size, clamped to 5–50.", typ="integer", default=20),
]
ep("GET", "/app/orders", APPT + " – Orders", "List orders (website orders + ERP invoices)",
   "Combined, paginated list of England website orders and Accountrix ERP invoices (read-only copies). "
   "Before answering it may run a throttled ERP sync. ERP cards carry `payment` (from the ERP's receipts); website "
   "cards do not. `counts` gives every tab's total for the same filters.",
   auth="app", audience="mobile", used_by_app=True, params=ORDER_FILTERS,
   ok=app({"orders": {"type": "array", "items": ref("OrderCard")},
           "meta": {"type": "object", "properties": {
               "tab": {"type": "string"}, "page": {"type": "integer"}, "per_page": {"type": "integer"},
               "total": {"type": "integer"}, "last_page": {"type": "integer"}, "has_more": {"type": "boolean"},
               "today": {"type": "string", "format": "date"}, "timezone": {"type": "string", "example": "Asia/Karachi"}}},
           "counts": {"type": "object", "properties": {k: {"type": "integer"} for k in ["today", "tomorrow", "previous", "all"]}},
           "sources": {"type": "object", "properties": {"website": {"type": "object", "properties": {"enabled": {"type": "boolean"}}},
                                                       "erp": ref("ErpSourceStatus")}}},
          "Orders retrieved.",
          {"orders": [{"id": 67, "key": "erp-67", "origin": "erp", "code": "67", "status": "posted", "source": "erp",
                       "placed_at": "2026-11-20T09:12:00+00:00", "order_date": "2026-11-20", "delivery_date": None,
                       "effective_date": "2026-11-20", "customer": {"name": "Sample Store", "phone": "03000000000", "city": "Lahore"},
                       "pandi_name": None, "adda_name": None,
                       "items": [{"id": 1, "name": "England Product", "sub": "", "unit": "CTN", "qty": 2}], "items_count": 1,
                       "builty": {"front": {"uploaded": False, "uploaded_at": None}, "back": {"uploaded": False, "uploaded_at": None},
                                  "uploaded_count": 0, "complete": False},
                       "payment": {"status": "unpaid", "amount": 2100, "paid": 0, "remaining": 2100, "scope": "whole_invoice",
                                   "source": "erp", "checked_at": "2026-11-20T15:10:33+00:00"}}],
           "meta": {"tab": "today", "page": 1, "per_page": 20, "total": 1, "last_page": 1, "has_more": False,
                    "today": "2026-11-20", "timezone": "Asia/Karachi"},
           "counts": {"today": 1, "tomorrow": 0, "previous": 41, "all": 42},
           "sources": {"website": {"enabled": True}, "erp": {"enabled": True, "last_success_at": "2026-11-20T15:10:33+00:00",
                                                             "last_attempt_at": "2026-11-20T15:10:33+00:00", "ok": True, "error": None}}}),
   errors=[APP_401])
ep("GET", "/app/orders/{id}", APPT + " – Orders", "Website order detail", auth="app", audience="mobile", used_by_app=True,
   params=[ID], ok=app({"order": ref("OrderDetail")}, "Order retrieved."), errors=[APP_401, APP_404])
DELIVERY_BODY = json_body({
    "order_code": {"type": "string", "description": "Optional safety check: when sent it must equal the order's code."},
    "delivery_date": {"type": "string", "format": "date", "description": "Y-m-d; empty string clears it."},
    "pandi_name": {"type": "string", "maxLength": 120, "description": "Empty clears it."},
    "adda_name": {"type": "string", "maxLength": 120, "description": "Empty clears it."}},
    [], {"order_code": "ENG-1007", "delivery_date": "2026-11-25", "pandi_name": "Sample Pandi", "adda_name": "Sample Adda"},
    "Only the keys sent are changed. Stored in the England database only (never in the ERP).")
ep("PATCH", "/app/orders/{id}/delivery", APPT + " – Orders", "Save delivery details (website order)",
   "Updates delivery date, Pandi name and Adda name for a website order.", auth="app", audience="mobile", used_by_app=True,
   params=[ID], body=DELIVERY_BODY, ok=app({"order": ref("OrderDetail")}, "Delivery details saved."),
   errors=[APP_401, APP_404, APP_409, APP_422])
ep("GET", "/app/orders/{id}/builty", APPT + " – Builty", "Builty photos of a website order",
   "Returns both sides with 30-minute signed image URLs.", auth="app", audience="mobile", used_by_app=True, params=[ID],
   ok=app({"origin": {"type": "string"}, "order_id": {"type": "integer"}, "order_code": {"type": "string"},
           "builty": ref("BuiltyInfo")}, "Builty images retrieved."), errors=[APP_401, APP_404])
BUILTY_BODY = form_body({
    "order_code": {"type": "string", "description": "Required: must equal the order's code."},
    "image": {"type": "string", "format": "binary", "description": "JPEG, PNG or WebP; max 10 MB; shortest useful edge 200 px; "
              "images over 2400 px are scaled down. `slip` is accepted as a legacy field name."}},
    ["order_code", "image"], {"order_code": "ENG-1007"},
    "Replacing a side keeps the previous photo in history (fmcg_builty_photos); nothing is deleted.")
BUILTY_OK = app({"origin": {"type": "string"}, "order_id": {"type": "integer"}, "order_code": {"type": "string"},
                 "side": {"type": "string"}, "builty": ref("BuiltyInfo")}, "Builty front image saved.")
BUILTY_ERR = [APP_401, APP_404, APP_409,
              ("422", "Photo missing, wrong type, unreadable, too small or too large.", "AppError",
               {"error": True, "message": "Photo is too large (max 10 MB).", "code": 422,
                "data": {"reason": "image_too_large", "fields": {"image": "Photo is too large (max 10 MB)."}}}),
              APP_429]
ep("POST", "/app/orders/{id}/builty/{side}", APPT + " – Builty", "Upload / replace a Builty side (website order)",
   "Stores the photo and, if the order is linked to an ERP invoice, sends it to the ERP after the response. "
   "Rate limited to 30 per minute.", auth="app", audience="mobile", used_by_app=True, params=[ID, SIDE],
   body=BUILTY_BODY, ok=BUILTY_OK, ok_status=201, errors=BUILTY_ERR, mw=["throttle:30,1"])
SIGNED = [p_query("expires", "Signature expiry (unix time) — part of the signed URL.", typ="integer", required=True),
          p_query("signature", "URL signature — part of the signed URL.", required=True),
          p_query("v", "First 12 hex chars of the image's sha256; a replaced image answers 410.")]
IMG_ERR = [("403", "Signature invalid or expired.", "AppError",
            {"error": True, "message": "This image link has expired. Open the order again.", "code": 403, "data": {"reason": "link_expired"}}),
           ("404", "No image for that side.", "AppError",
            {"error": True, "message": "No Builty front image for this order.", "code": 404, "data": {"reason": "image_not_found"}}),
           ("410", "The image was replaced since the link was made.", "AppError",
            {"error": True, "message": "This image has been replaced. Open the order again.", "code": 410, "data": {"reason": "image_replaced"}})]
ep("GET", "/app/orders/{id}/builty/{side}/image", APPT + " – Builty", "Builty image bytes (signed URL, website order)",
   "Opened via the `url` from a Builty response — no bearer header needed. The signature binds order id, side and "
   "image version; valid 30 minutes. Rate limited to 120 per minute.",
   auth="signed", audience="mobile", used_by_app=True, params=[ID, SIDE] + SIGNED, ok=("image", None), errors=IMG_ERR,
   mw=["signed:relative", "throttle:120,1"])
ep("POST", "/app/orders/{id}/slip", APPT + " – Builty", "Legacy: upload Builty front (APK 1.1.x)",
   "Same as POST /app/orders/{id}/builty/front.", auth="app", audience="mobile", params=[ID], body=BUILTY_BODY,
   ok=BUILTY_OK, ok_status=201, errors=BUILTY_ERR)
ep("GET", "/app/orders/{id}/slip", APPT + " – Builty", "Legacy: Builty front image bytes (APK 1.1.x)",
   "Streams the current front image with a bearer token (no signature).", auth="app", audience="mobile", params=[ID],
   ok=("image", None), errors=[APP_401, IMG_ERR[1]])
ep("GET", "/app/orders/{id}/erp-link", APPT + " – ERP link & sync", "ERP invoice link of a website order",
   "Shows the current link (or null) and up to 20 ERP invoices to choose from.", auth="app", audience="mobile",
   used_by_app=True, params=[ID, p_query("q", "Filter candidates by invoice no, customer name or phone (4+ digits).")],
   ok=app({"order_id": {"type": "integer"}, "order_code": {"type": "string"}, "erp_link": ref("ErpLinkStatus"),
           "candidates": {"type": "array", "items": {"type": "object", "properties": {
               "id": {"type": "integer"}, "invoice_no": {"type": "string"}, "customer_name": {"type": "string"},
               "customer_phone": {"type": "string"}, "city": {"type": "string"}, "sale_date": {"type": "string", "format": "date"},
               "total": {"type": "number"}, "linked_here": {"type": "boolean"}}}}}, "ERP invoice link retrieved."),
   errors=[APP_401, APP_404])
ep("POST", "/app/orders/{id}/erp-link", APPT + " – ERP link & sync", "Link a website order to an ERP invoice",
   "Links the order to one ERP invoice (both `erp_sale` and its `invoice_no` must match). Builty photos then also "
   "reach that ERP sale. 201 when newly linked, 200 when already linked to the same invoice. Rate limited 30/min.",
   auth="app", audience="mobile", used_by_app=True, params=[ID], mw=["throttle:30,1"],
   body=json_body({"order_code": {"type": "string"}, "erp_sale": {"type": "integer", "description": "Local ERP sale id (candidates[].id)."},
                   "invoice_no": {"type": "string"}}, ["order_code", "erp_sale", "invoice_no"],
                  {"order_code": "ENG-1007", "erp_sale": 67, "invoice_no": "67"}),
   ok=app({"order_id": {"type": "integer"}, "order_code": {"type": "string"}, "erp_link": ref("ErpLinkStatus")},
          "Order linked to the ERP invoice."), ok_status=201,
   errors=[APP_401, APP_404, APP_409, APP_422,
           ("409", "Invoice number mismatch, order already linked, or invoice linked elsewhere.", "AppError",
            {"error": True, "message": "This order is already linked to another ERP invoice. Unlink it first.", "code": 409,
             "data": {"reason": "order_linked"}})])
ep("DELETE", "/app/orders/{id}/erp-link", APPT + " – ERP link & sync", "Unlink a website order from its ERP invoice",
   "Removes the link. Photos already sent stay in the ERP. Rate limited 30/min.", auth="app", audience="mobile",
   used_by_app=True, params=[ID], mw=["throttle:30,1"],
   body=json_body({"order_code": {"type": "string"}}, ["order_code"], {"order_code": "ENG-1007"}),
   ok=app({"order_id": {"type": "integer"}, "order_code": {"type": "string"}, "erp_link": {"type": "object", "nullable": True},
           "unlinked_invoice_no": {"type": "string", "nullable": True},
           "sent_to_erp": {"type": "array", "items": {"type": "string", "enum": ["front", "back"]}}}, "Order unlinked from ERP invoice 67."),
   errors=[APP_401, APP_404, APP_409])
ep("GET", "/app/orders/{id}/erp-sync", APPT + " – ERP link & sync", "Builty → ERP sync status (website order)",
   auth="app", audience="mobile", params=[ID], ok=app(S["SyncState"]["properties"], "ERP sync status."),
   errors=[APP_401, APP_404])
ep("POST", "/app/orders/{id}/erp-sync/retry", APPT + " – ERP link & sync", "Retry sending Builty to the ERP (website order)",
   "Idempotent: the ERP keeps one document per sha256. Rate limited 20/min.", auth="app", audience="mobile",
   params=[ID], mw=["throttle:20,1"], body=json_body({"order_code": {"type": "string"}}, ["order_code"], {"order_code": "ENG-1007"}),
   ok=app(dict(S["SyncState"]["properties"], result={"type": "object", "additionalProperties": True}), "Retry finished."),
   errors=[APP_401, APP_404, APP_409,
           ("409", "Order not linked to an ERP invoice.", "AppError",
            {"error": True, "message": "This order is not linked to an ERP invoice yet.", "code": 409, "data": {"reason": "not_linked"}}),
           ("503", "Sending to the ERP is not configured.", "AppError",
            {"error": True, "message": "Sending to the ERP is not set up on the server.", "code": 503, "data": {"reason": "erp_not_configured"}})])

ERPT = APPT + " – ERP sales"
ep("POST", "/app/erp-sales/sync", ERPT, "Refresh ERP sales now",
   "Pulls new/changed invoices and payment states from the Accountrix ERP into the England database (read-only for "
   "the ERP). Rate limited to 6 per minute per caller.", auth="app", audience="mobile", used_by_app=True,
   mw=["throttle:erp-sync"],
   ok=app({"summary": {"type": "object", "properties": {k: {"type": "integer"} for k in
                       ["fetched", "upserted", "removed", "restored", "healed", "pages"]}, "additionalProperties": True},
           "erp": ref("ErpSourceStatus")}, "ERP sales refreshed."),
   errors=[APP_401, APP_429,
           ("502", "The ERP could not be reached.", "AppError",
            {"error": True, "message": "Could not reach the ERP. The last copied sales are still shown.", "code": 502, "data": {"reason": "erp_unreachable"}}),
           ("503", "ERP not configured on this server.", "AppError",
            {"error": True, "message": "ERP sales are not connected on this server.", "code": 503, "data": {"reason": "erp_not_configured"}})])
ep("GET", "/app/erp-sales/{id}", ERPT, "ERP invoice detail", "Includes `payment`, ERP fields and Builty.",
   auth="app", audience="mobile", used_by_app=True, params=[ID],
   ok=app({"order": ref("OrderDetail")}, "ERP sale retrieved."), errors=[APP_401, APP_404])
ep("PATCH", "/app/erp-sales/{id}/delivery", ERPT, "Save delivery details (ERP invoice)",
   "Stored in the England database (fmcg_erp_sale_deliveries); the ERP invoice is never changed.",
   auth="app", audience="mobile", used_by_app=True, params=[ID], body=DELIVERY_BODY,
   ok=app({"order": ref("OrderDetail")}, "Delivery details saved."), errors=[APP_401, APP_404, APP_409, APP_422])
ep("GET", "/app/erp-sales/{id}/builty", ERPT, "Builty photos of an ERP invoice", auth="app", audience="mobile",
   used_by_app=True, params=[ID],
   ok=app({"origin": {"type": "string"}, "order_id": {"type": "integer"}, "order_code": {"type": "string"},
           "builty": ref("BuiltyInfo")}, "Builty images retrieved."), errors=[APP_401, APP_404])
ep("POST", "/app/erp-sales/{id}/builty/{side}", ERPT, "Upload / replace a Builty side (ERP invoice)",
   "Stored in England and then sent to the ERP sale after the response. Rate limited 30/min.", auth="app",
   audience="mobile", used_by_app=True, params=[ID, SIDE], body=BUILTY_BODY, ok=BUILTY_OK, ok_status=201,
   errors=BUILTY_ERR, mw=["throttle:30,1"])
ep("GET", "/app/erp-sales/{id}/builty/{side}/image", ERPT, "Builty image bytes (signed URL, ERP invoice)",
   "Same rules as the website-order image route.", auth="signed", audience="mobile", used_by_app=True,
   params=[ID, SIDE] + SIGNED, ok=("image", None), errors=IMG_ERR, mw=["signed:relative", "throttle:120,1"])
ep("GET", "/app/erp-sales/{id}/erp-sync", ERPT, "Builty → ERP sync status (ERP invoice)", auth="app",
   audience="mobile", params=[ID], ok=app(S["SyncState"]["properties"], "ERP sync status."), errors=[APP_401, APP_404])
ep("POST", "/app/erp-sales/{id}/erp-sync/retry", ERPT, "Retry sending Builty to the ERP (ERP invoice)",
   "Rate limited 20/min.", auth="app", audience="mobile", params=[ID], mw=["throttle:20,1"],
   body=json_body({"order_code": {"type": "string", "description": "The invoice number."}}, ["order_code"], {"order_code": "67"}),
   ok=app(dict(S["SyncState"]["properties"], result={"type": "object", "additionalProperties": True}), "Retry finished."),
   errors=[APP_401, APP_404, APP_409])

NT = APPT + " – Notifications"
ep("GET", "/app/notifications", NT, "Staff inbox", "Latest 100 notifications with this admin's read state.",
   auth="app", audience="mobile", used_by_app=True,
   ok=app({"notifications": {"type": "array", "items": ref("AppNotification")}, "unread": {"type": "integer"}},
          "Notifications retrieved."), errors=[APP_401])
ep("POST", "/app/notifications/read-all", NT, "Mark all notifications read", "Rate limited 30/min.", auth="app",
   audience="mobile", used_by_app=True, mw=["throttle:30,1"],
   ok=app({"marked": {"type": "integer"}}, "3 notifications marked as read."), errors=[APP_401, APP_429])
ep("POST", "/app/notifications/{id}/read", NT, "Mark one notification read", "Rate limited 120/min.", auth="app",
   audience="mobile", used_by_app=True, params=[ID], mw=["throttle:120,1"],
   ok=app({"notification": ref("AppNotification")}, "Marked as read."),
   errors=[APP_401, ("404", "No such notification.", "AppError",
                     {"error": True, "message": "No such notification.", "code": 404, "data": {"reason": "not_found"}})])
DT = APPT + " – Push devices"
ep("POST", "/app/devices", DT, "Register this phone for push (FCM)",
   "Stores the FCM registration token against the admin and this app sign-in. Rate limited 30/min.",
   auth="app", audience="mobile", used_by_app=True, mw=["throttle:30,1"],
   body=json_body({"token": {"type": "string", "maxLength": 4096, "description": "FCM registration token (no whitespace)."},
                   "device_id": {"type": "string", "pattern": "^[A-Za-z0-9_-]{8,64}$"},
                   "platform": {"type": "string", "enum": ["android"], "default": "android"},
                   "app_version": {"type": "string", "maxLength": 20}}, ["token"],
                  {"token": "{{fcm_token}}", "device_id": "pixel-test-0001", "platform": "android", "app_version": "1.8.3"}),
   ok=app({"device": {"type": "object", "properties": {"id": {"type": "integer"}, "registered": {"type": "boolean"}}}}, "Device registered."),
   errors=[APP_401, APP_422, APP_429])
ep("POST", "/app/devices/unregister", DT, "Remove a push token", "Rate limited 30/min.", auth="app", audience="mobile",
   used_by_app=True, mw=["throttle:30,1"], body=json_body({"token": {"type": "string"}}, ["token"], {"token": "{{fcm_token}}"}),
   ok=app({"removed": {"type": "integer"}}, "Device removed."), errors=[APP_401, APP_422])

# ---------------- Storefront (public) ----------------
CT = "Storefront – Catalog"
ep("GET", "/categories", CT, "Categories", "Active categories with product counts. Cached 15 s (ETag).",
   ok=site({"data": {"type": "array", "items": ref("Category")}}))
ep("GET", "/products", CT, "Products",
   params=[p_query("cat", "Category slug or `all`.", default="all"), p_query("q", "Search text."),
           p_query("sort", "Sort order.", default="popular")],
   ok=site({"data": {"type": "array", "items": ref("Product")}}))
ep("GET", "/products/top-selling", CT, "Top-selling products (8)", ok=site({"data": {"type": "array", "items": ref("Product")}}))
ep("GET", "/products/{id}", CT, "Product detail", params=[p_path("id", "Product id.", typ="string", example="29")],
   ok=site({"data": ref("Product")}),
   errors=[("404", "Product not found.", "SiteError", {"ok": False, "error": "Product nahi mila"})])
ep("GET", "/offers", CT, "Offers", ok=site({"data": {"type": "array", "items": ref("Offer")}}))
ep("GET", "/offers/featured", CT, "Featured offers (hero + sides)",
   ok=site({"data": {"type": "object", "properties": {"hero": ref("Offer"), "sides": {"type": "array", "items": ref("Offer")}}}}))
ep("GET", "/offers/{slug}", CT, "Offer detail", params=[p_path("slug", "Offer slug.", typ="string", example="deal-7")],
   ok=site({"data": ref("Offer")}), errors=[("404", "Offer not found.", "SiteError", {"ok": False, "error": "Offer nahi mili"})])
ep("GET", "/blogs", CT, "Published blog posts", ok=site({"data": {"type": "array", "items": ref("Blog")}}))
ep("GET", "/blogs/{slug}", CT, "Blog post", params=[p_path("slug", "Blog slug.", typ="string")],
   ok=site({"data": ref("Blog")}), errors=[("404", "Not found or not published.", "SiteError", {"ok": False, "error": "Blog nahi mila"})])
ep("GET", "/homepage-videos", CT, "Homepage reel videos (active)",
   ok=site({"data": {"type": "array", "items": {"type": "object", "additionalProperties": True}}}))
RT = "Storefront – Reviews"
ep("GET", "/products/{id}/reviews", RT, "Product reviews + rating summary", params=[p_path("id", "Product id.", typ="string")],
   ok=site({"data": {"type": "object", "properties": {"reviews": {"type": "array", "items": ref("Review")},
                                                       "summary": {"type": "object", "additionalProperties": True}}}}))
ep("GET", "/reviews/featured", RT, "Featured approved reviews",
   params=[p_query("limit", "How many (default 12).", typ="integer", default=12)],
   ok=site({"data": {"type": "array", "items": ref("Review")}}))
ep("POST", "/products/{id}/reviews", RT, "Submit a product review",
   "Anonymous or customer (optional bearer). A signed-in customer may review each product once. Retires the catalogue cache.",
   auth="customer_optional", params=[p_path("id", "Product id.", typ="string")], safe=False,
   body=json_body({"customer_name": {"type": "string", "minLength": 2, "description": "Optional when signed in."},
                   "rating": {"type": "integer", "minimum": 1, "maximum": 5}, "comment": {"type": "string", "minLength": 3}},
                  ["rating", "comment"], {"customer_name": "Test Shopper", "rating": 5, "comment": "Test review — do not send to production."}),
   ok=site({"data": ref("Review")}), ok_status=201,
   errors=[SITE_422, ("409", "Customer already reviewed this product.", "SiteError",
                      {"ok": False, "error": "Aap is product ka review pehle de chuke hain."})])
MT = "Storefront – Media files"
ep("GET", "/image", MT, "Image file", "Serves an uploaded image (cached one year, immutable).",
   params=[p_query("file", "Stored file name.", required=True, example="1785335811_ispaghol 1.png"),
           p_query("w", "Resized width; snapped to 160, 320, 480, 640, 960 or 1280.", typ="integer")],
   ok=("image", None), errors=[("404", "Image not found (text/plain).", None, "Image not found")])
ep("GET", "/pdf", MT, "PDF document file", params=[p_query("file", "Stored PDF file name.", required=True)],
   ok=("pdf", None), errors=[("404", "PDF not found (text/plain).", None, "PDF not found")])
ep("GET", "/video", MT, "Video file", "Homepage reel or product video.",
   params=[p_query("file", "Stored video file name.", required=True)], ok=("video", None),
   errors=[("404", "Video not found (text/plain).", None, "Video not found")])
CK = "Storefront – Cart & checkout"
ITEMS = {"type": "array", "items": ref("CartRow")}
ep("POST", "/promo/validate", CK, "Validate a promo code against a cart", safe=False,
   body=json_body({"code": {"type": "string"}, "items": ITEMS}, ["code"],
                  {"code": "TESTCODE", "items": [{"id": "29", "unit": "box", "qty": 2}]}),
   ok=site({"valid": {"type": "boolean"}, "code": {"type": "string"}, "reason": {"type": "string"},
            "totals": ref("Totals")}), notes="Read-only: prices the cart, saves nothing.")
ep("POST", "/cart/quote", CK, "Price a cart", safe=False,
   body=json_body({"items": ITEMS, "code": {"type": "string", "nullable": True}}, ["items"],
                  {"items": [{"id": "29", "unit": "box", "qty": 2}], "code": None}),
   ok=site({"totals": ref("Totals")}), notes="Read-only: prices the cart, saves nothing.")
ep("POST", "/checkout", CK, "Place an order",
   "Creates a website order (status `pending`), reserves stock and returns the order plus a customer session when the "
   "phone matches an account. **Creates real orders — never call against production when testing.**", safe=False,
   body=json_body({"name": {"type": "string", "minLength": 3}, "phone": {"type": "string", "description": "11 digits."},
                   "email": {"type": "string"}, "address": {"type": "string", "minLength": 6}, "city": {"type": "string"},
                   "note": {"type": "string"}, "code": {"type": "string"}, "items": ITEMS},
                  ["name", "phone", "address", "items"],
                  {"name": "Test Shopper", "phone": "03000000000", "address": "Test address, local only", "city": "Lahore",
                   "items": [{"id": "29", "unit": "box", "qty": 1}]}),
   ok=site({"order": ref("ShopOrder"), "session": {"type": "object", "nullable": True, "properties": {
       "token": {"type": "string"}, "customer": ref("ShopCustomer")}}}), ok_status=201,
   errors=[SITE_422])
OT = "Storefront – Order tracking"
ep("POST", "/orders/lookup", OT, "Find orders by phone number", safe=False,
   body=json_body({"phone": {"type": "string"}}, ["phone"], {"phone": "03000000000"}),
   ok=site({"found": {"type": "boolean"}, "customer": {"allOf": [ref("ShopCustomer")], "nullable": True},
            "orders": {"type": "array", "items": ref("ShopOrder")}}), notes="Read-only.")
ep("GET", "/orders/{code}", OT, "Order by code", "Accepts `ENG-1007`, `OS-7` or `#7` style codes.",
   params=[p_path("code", "Order code.", typ="string", example="ENG-1007")], ok=site({"order": ref("ShopOrder")}),
   errors=[SITE_404])

CA = "Customer – Auth"
ep("POST", "/auth/customer/register", CA, "Register a customer", safe=False,
   body=json_body({"name": {"type": "string", "minLength": 3}, "phone": {"type": "string", "description": "11 digits."},
                   "password": {"type": "string", "minLength": 6, "format": "password"}, "email": {"type": "string"},
                   "address": {"type": "string"}, "city": {"type": "string"}}, ["name", "phone", "password"],
                  {"name": "Test Shopper", "phone": "03000000000", "password": "{{customer_password}}"}),
   ok=site({"token": {"type": "string"}, "customer": ref("ShopCustomer")}), ok_status=201,
   errors=[SITE_422, ("409", "Phone/email already registered.", "SiteError", {"ok": False, "error": "Register nahi ho saka"})])
ep("POST", "/auth/customer/login", CA, "Customer login (phone or email + password)", safe=False,
   body=json_body({"identifier": {"type": "string", "description": "Phone or email."}, "password": {"type": "string", "format": "password"}},
                  ["identifier", "password"], {"identifier": "{{customer_phone}}", "password": "{{customer_password}}"}),
   ok=site({"token": {"type": "string"}, "customer": ref("ShopCustomer")}),
   errors=[("401", "Wrong credentials.", "SiteError", {"ok": False, "error": "Ghalat number/email ya password"})])
ep("POST", "/auth/customer/phone-login", CA, "Customer phone login (creates the account if new)", safe=False,
   body=json_body({"phone": {"type": "string", "description": "11 digits."}, "name": {"type": "string"},
                   "email": {"type": "string"}, "city": {"type": "string"}, "address": {"type": "string"}}, ["phone"],
                  {"phone": "{{customer_phone}}", "name": "Test Shopper"}),
   ok=site({"token": {"type": "string"}, "customer": ref("ShopCustomer")}), errors=[SITE_422])
ep("POST", "/auth/customer/logout", CA, "Customer logout", "Revokes the bearer token if one is sent.",
   auth="customer_optional", ok=site({"loggedOut": {"type": "boolean"}}))
CU = "Customer – Account"
ep("GET", "/auth/customer/me", CU, "Current customer", auth="customer", audience="customer",
   ok=site({"customer": ref("ShopCustomer")}), errors=[CUST_401])
ep("GET", "/customer/orders", CU, "My orders", auth="customer", audience="customer",
   ok=site({"customer": ref("ShopCustomer"), "orders": {"type": "array", "items": ref("ShopOrder")}}), errors=[CUST_401])
CART = {"type": "object", "properties": {"rows": {"type": "array", "items": ref("CartRow")}, "code": {"type": "string", "nullable": True}}}
ep("GET", "/customer/cart", CU, "Saved cart", auth="customer", audience="customer", ok=site({"data": CART}), errors=[CUST_401])
for m in ("PUT", "POST"):
    ep(m, "/customer/cart", CU, "Save cart" + (" (POST alias)" if m == "POST" else ""), auth="customer", audience="customer",
       body=json_body({"rows": {"type": "array", "items": ref("CartRow")}, "code": {"type": "string", "nullable": True}}, [],
                      {"rows": [{"id": "29", "unit": "box", "qty": 2}], "code": None}),
       ok=site({"data": CART}), errors=[CUST_401])
ep("DELETE", "/customer/cart", CU, "Clear saved cart", auth="customer", audience="customer", ok=site({"data": CART}), errors=[CUST_401])

# ---------------- Admin panel ----------------
AA = "Admin – Auth"
ep("POST", "/auth/admin/login", AA, "Admin panel login",
   "Returns an admin-panel token and revokes the account's other panel tokens (the England Orders app token is kept). "
   "Admin endpoints accept only accounts with role `admin`.", audience="admin", safe=False,
   body=json_body({"username": {"type": "string"}, "password": {"type": "string", "format": "password"}},
                  ["username", "password"], {"username": "{{admin_username}}", "password": "{{admin_password}}"}),
   ok=site({"token": {"type": "string"}, "user": ref("AppUser")}),
   errors=[("401", "Wrong credentials.", "SiteError", {"ok": False, "error": "Ghalat username ya password"})])
ep("POST", "/auth/admin/logout", AA, "Admin panel logout", auth="admin_optional", audience="admin",
   ok=site({"loggedOut": {"type": "boolean"}}))
ep("GET", "/auth/admin/me", AA, "Current admin", auth="admin", audience="admin", ok=site({"user": ref("AppUser")}), errors=[ADMIN_401])

def crud(base, tag, noun, key, list_key="data", body=None, show=True, put=True, post_update=True, delete=True,
         store=True, store_key=None, notes_update=None):
    pid = p_path("id", noun + " id.", example=1)
    ep("GET", base, tag, "List " + noun + "s", auth="admin", audience="admin",
       ok=site({list_key: {"type": "array", "items": {"type": "object", "additionalProperties": True}}}), errors=[ADMIN_401])
    if store:
        ep("POST", base, tag, "Create " + noun, auth="admin", audience="admin", body=body,
           ok=site({store_key or key: {"type": "object", "additionalProperties": True}}), ok_status=201,
           errors=[ADMIN_401, SITE_422])
    if show:
        ep("GET", base + "/{id}", tag, noun.capitalize() + " detail", auth="admin", audience="admin", params=[pid],
           ok=site({key: {"type": "object", "additionalProperties": True}}), errors=[ADMIN_401, SITE_404])
    if post_update:
        ep("POST", base + "/{id}", tag, "Update " + noun + " (multipart POST)",
           (notes_update or "") + " POST is accepted so browsers can send multipart files on update.",
           auth="admin", audience="admin", params=[pid], body=body,
           ok=site({key: {"type": "object", "additionalProperties": True}}), errors=[ADMIN_401, SITE_404, SITE_422])
    if put:
        ep("PUT", base + "/{id}", tag, "Update " + noun, notes_update or "", auth="admin", audience="admin", params=[pid],
           body=body, ok=site({key: {"type": "object", "additionalProperties": True}}), errors=[ADMIN_401, SITE_404, SITE_422])
    if delete:
        ep("DELETE", base + "/{id}", tag, "Delete " + noun, auth="admin", audience="admin", params=[pid],
           ok=("deleted", None), errors=[ADMIN_401])

AO = "Admin – Orders"
ep("GET", "/admin/orders", AO, "List website orders", auth="admin", audience="admin",
   params=[p_query("status", "Status or `all`.", default="all"), p_query("q", "Search text.")],
   ok=site({"data": {"type": "array", "items": ref("ShopOrder")}}), errors=[ADMIN_401])
ep("POST", "/admin/orders", AO, "Create an order (admin entry)", "Same pricing and stock rules as checkout; source `admin`.",
   auth="admin", audience="admin",
   body=json_body({"name": {"type": "string", "minLength": 3}, "phone": {"type": "string", "description": "10+ digits."},
                   "address": {"type": "string", "minLength": 6}, "city": {"type": "string"}, "email": {"type": "string"},
                   "note": {"type": "string"}, "code": {"type": "string"}, "items": ITEMS}, ["name", "phone", "address", "items"],
                  {"name": "Test Shopper", "phone": "03000000000", "address": "Test address, local only",
                   "items": [{"id": "29", "unit": "box", "qty": 1}]}),
   ok=site({"order": ref("ShopOrder")}), ok_status=201, errors=[ADMIN_401, SITE_422])
ep("GET", "/admin/orders/{id}", AO, "Order detail", auth="admin", audience="admin", params=[ID],
   ok=site({"order": ref("ShopOrder")}), errors=[ADMIN_401, SITE_404])
ep("PATCH", "/admin/orders/{id}/status", AO, "Change order status",
   "Cancelling restores stock; un-cancelling reserves it again. A real change notifies the staff app.",
   auth="admin", audience="admin", params=[ID],
   body=json_body({"status": {"type": "string", "enum": ["pending", "confirmed", "packed", "shipped", "delivered", "cancelled"]}},
                  ["status"], {"status": "confirmed"}),
   ok=site({"order": ref("ShopOrder")}), errors=[ADMIN_401, SITE_404, ("422", "Unknown status.", "SiteError", {"ok": False, "error": "Ghalat status"})])
ep("PATCH", "/admin/orders/{id}/items/{item}/discount", AO, "Set a line discount", auth="admin", audience="admin",
   params=[ID, p_path("item", "Order item id.", example=1)],
   body=json_body({"discount": {"type": "integer", "minimum": 0}}, ["discount"], {"discount": 50}),
   ok=site({"order": ref("ShopOrder")}), errors=[ADMIN_401, ("404", "Item not in this order.", "SiteError", {"ok": False, "error": "Item nahi mila"})])

CUSTB = json_body({k: {"type": "string"} for k in ["customer_name", "customer_address", "customer_phone_number", "shop_name",
                                                   "adda_name", "pandi_name", "ptcl_number", "email"]},
                  ["customer_name"], {"customer_name": "Test Store", "customer_phone_number": "03000000000"})
crud("/admin/customers", "Admin – Customers", "customer", "customer", body=CUSTB, post_update=False)
AP = "Admin – Profit (PIN)"
PIN = p_query("pin", "Profit PIN (also accepted in the body). Never share it.", required=True, example="{{profit_pin}}")
ep("POST", "/admin/profit/verify", AP, "Verify profit PIN", auth="admin", audience="admin",
   body=json_body({"pin": {"type": "string"}}, ["pin"], {"pin": "{{profit_pin}}"}), safe=False,
   ok=site({"unlocked": {"type": "boolean"}}), errors=[ADMIN_401, ("401", "Wrong PIN.", "SiteError", {"ok": False, "error": "Ghalat PIN"})])
ep("GET", "/admin/profit", AP, "Profit by product", auth="admin", audience="admin", params=[PIN],
   ok=site({"data": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
            "summary": {"type": "object", "properties": {"products": {"type": "integer"}, "total_potential": {"type": "number"},
                                                        "missing_cost": {"type": "integer"}}}}),
   errors=[ADMIN_401, ("401", "PIN missing/wrong.", "SiteError", {"ok": False, "error": "PIN required"})])
ep("GET", "/admin/profit/orders", AP, "Profit by order", auth="admin", audience="admin",
   params=[PIN, p_query("from", "From date.", fmt="date"), p_query("to", "To date.", fmt="date")],
   ok=site({"data": {"type": "object", "additionalProperties": True}}), errors=[ADMIN_401])
ep("GET", "/admin/profit/orders/{id}", AP, "Profit detail of one order", auth="admin", audience="admin", params=[ID, PIN],
   ok=site({"data": {"type": "object", "additionalProperties": True}}), errors=[ADMIN_401, SITE_404])

PRODB = form_body(dict({
    "product_name": {"type": "string", "minLength": 2}, "category_id": {"type": "integer"},
    "short_description": {"type": "string"}, "product_description": {"type": "string"},
    "unit_types": {"type": "array", "items": {"type": "string", "enum": ["cotton", "box", "packet", "dozen", "bundle", "piece"]}},
    "is_active": {"type": "boolean"}, "is_featured": {"type": "boolean"}, "show_profit_breakdown": {"type": "boolean"},
    "product_image": {"type": "string", "format": "binary"},
    "multiple_images[]": {"type": "array", "items": {"type": "string", "format": "binary"}},
    "existing_images": {"type": "string", "description": "Update only: JSON array (or comma list) of gallery files to keep."},
    "product_video": {"type": "string", "format": "binary", "description": "Direct upload (small files)."},
    "product_video_upload": {"type": "string", "description": "Id from POST /admin/video-uploads (large files)."},
    "product_video_action": {"type": "string", "enum": ["remove"]}},
    **{k: {"type": "number"} for k in ["piece_price", "box_price", "cotton_price", "packet_price", "dozen_price", "bundle_price",
                                       "production_piece_price", "production_box_price", "production_cotton_price",
                                       "production_packet_price", "production_dozen_price", "production_bundle_price",
                                       "dozen_in_box", "boxes_in_cotton", "pieces_per_bundle", "pieces_per_packet",
                                       "total_stock_cotton", "mrp_piece", "mrp_box", "mrp_carton", "mrp_packet",
                                       "mrp_dozen", "mrp_bundle"]}),
    ["product_name"], {"product_name": "TEST product (local only)", "box_price": "100", "is_active": "0"},
    "Updates are full replacements of the price/stock fields: omitted numbers become 0/null.")
crud("/admin/products", "Admin – Products", "product", "product", body=PRODB,
     notes_update="Full replacement of the product fields (see request body notes).")
VU = "Admin – Product video upload"
ep("POST", "/admin/video-uploads", VU, "Start a chunked video upload",
   "For product videos up to 256 MB. Then send 4 MB pieces, then save the product with `product_video_upload`.",
   auth="admin", audience="admin",
   body=json_body({"name": {"type": "string", "description": "mp4, webm, mov, m4v or ogg."}, "size": {"type": "integer", "maximum": 268435456}},
                  ["name", "size"], {"name": "clip.mp4", "size": 1048576}),
   ok=site({"id": {"type": "string"}, "name": {"type": "string"}, "size": {"type": "integer"}, "piece": {"type": "integer"}}),
   errors=[ADMIN_401, ("422", "Wrong type, empty or too large.", "SiteError", {"ok": False, "error": "Video file khali hai."})])
ep("POST", "/admin/video-uploads/{id}", VU, "Send one piece", auth="admin", audience="admin",
   params=[p_path("id", "Upload id.", typ="string")],
   body=form_body({"index": {"type": "integer", "minimum": 0}, "chunk": {"type": "string", "format": "binary"}}, ["index", "chunk"], {"index": "0"}),
   ok=site({}), errors=[ADMIN_401, ("409", "Piece missing or partial.", "SiteError", {"ok": False, "error": "Video ka hissa server tak nahi pohncha."})])
ep("DELETE", "/admin/video-uploads/{id}", VU, "Discard an upload", auth="admin", audience="admin",
   params=[p_path("id", "Upload id.", typ="string")], ok=site({}), errors=[ADMIN_401])
crud("/admin/categories", "Admin – Categories", "category", "category", show=False,
     body=form_body({"name": {"type": "string", "minLength": 2}, "display_order": {"type": "integer"},
                     "is_active": {"type": "boolean"}, "image": {"type": "string", "format": "binary"}},
                    ["name"], {"name": "TEST category (local only)", "display_order": "0", "is_active": "0"}))
crud("/admin/offers", "Admin – Offers", "offer", "offer", show=False,
     body=form_body({"main_product_id": {"type": "integer"}, "main_unit_type": {"type": "string", "default": "box"},
                     "main_quantity": {"type": "integer", "minimum": 1}, "is_other_product_free": {"type": "boolean"},
                     "free_product_id": {"type": "integer"}, "free_unit_type": {"type": "string"},
                     "free_quantity": {"type": "integer", "minimum": 1}, "is_active": {"type": "boolean"},
                     "banner_image": {"type": "string", "format": "binary"}},
                    ["main_product_id"], {"main_product_id": "29", "main_quantity": "10", "free_quantity": "1", "is_active": "0"}))
ep("GET", "/admin/reports/summary", "Admin – Reports", "Dashboard summary", auth="admin", audience="admin",
   ok=site({"cards": {"type": "object", "properties": {k: {"type": "integer"} for k in
                                                       ["orders", "revenue", "customers", "products", "discount", "avgOrder"]}},
            "statusBreakdown": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
            "topProducts": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
            "daily": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
            "lowStock": {"type": "array", "items": {"type": "object", "additionalProperties": True}},
            "recentOrders": {"type": "array", "items": {"type": "object", "additionalProperties": True}}}),
   errors=[ADMIN_401])
crud("/admin/reviews", "Admin – Reviews", "review", "data", store=False, show=False,
     body=json_body({"status": {"type": "string"}, "rating": {"type": "integer"}, "comment": {"type": "string"},
                     "customer_name": {"type": "string"}}, [], {"status": "approved"}))
ep("GET", "/admin/notifications", "Admin – Notifications", "Admin panel bell (latest orders + reviews)", auth="admin", audience="admin",
   ok=site({"data": {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {
       "type": {"type": "string", "enum": ["order", "review"]}, "title": {"type": "string"}, "text": {"type": "string"},
       "time": {"type": "string", "nullable": True}, "link": {"type": "string"}}}}, "count": {"type": "integer"}}}}),
   errors=[ADMIN_401])
HV = "Admin – Homepage videos"
HVB = form_body({"title": {"type": "string"}, "position": {"type": "integer", "minimum": 1}, "is_active": {"type": "boolean"},
                 "source_type": {"type": "string", "enum": ["upload", "drive"]}, "video": {"type": "string", "format": "binary"},
                 "drive_url": {"type": "string", "description": "Google Drive share link (when source_type=drive)."}},
                [], {"title": "TEST reel (local only)", "position": "1", "is_active": "0", "source_type": "drive", "drive_url": ""},
                "Create needs either a `video` file or a Drive link.")
crud("/admin/homepage-videos", "Admin – Homepage videos", "homepage video", "video", show=False, body=HVB)
ep("POST", "/admin/homepage-videos/reorder", HV, "Reorder homepage videos", auth="admin", audience="admin",
   body=json_body({"order": {"type": "array", "items": {"type": "integer"}, "description": "Video ids in display order (JSON array or comma list)."}},
                  ["order"], {"order": [3, 1, 2]}),
   ok=site({"data": {"type": "array", "items": {"type": "object", "additionalProperties": True}}}), errors=[ADMIN_401, SITE_422])
crud("/admin/blogs", "Admin – Blogs", "blog", "blog",
     body=form_body({"title": {"type": "string", "minLength": 2}, "slug": {"type": "string"}, "excerpt": {"type": "string"},
                     "content": {"type": "string"}, "author": {"type": "string", "default": "England"},
                     "status": {"type": "string", "enum": ["published", "draft"], "default": "published"},
                     "image": {"type": "string", "format": "binary"}}, ["title"],
                    {"title": "TEST blog (local only)", "status": "draft"}))
crud("/admin/pdf-documents", "Admin – PDF documents", "PDF document", "document",
     body=form_body({"title": {"type": "string"}, "position": {"type": "integer", "minimum": 1},
                     "file": {"type": "string", "format": "binary", "description": "PDF file (required on create)."}},
                    ["title"], {"title": "TEST document (local only)", "position": "1"}))

# ---------------------------------------------------------------------------------------------
# Builders
# ---------------------------------------------------------------------------------------------
AUTH_SCHEME = {"app": "StaffAppBearer", "app_optional": "StaffAppBearer", "admin": "AdminBearer",
               "admin_optional": "AdminBearer", "customer": "CustomerBearer", "customer_optional": "CustomerBearer"}
AUDIENCE_NOTE = {"mobile": "England Orders app (internal staff)", "storefront": "Public website (englandwaly.com)",
                 "customer": "Website customer account", "admin": "Website admin panel (internal)", "system": "Monitoring"}


def op_id(e):
    s = e["method"].lower() + "_" + re.sub(r"[^a-zA-Z0-9]+", "_", e["path"]).strip("_")
    return s or e["method"].lower() + "_root"


def media_response(kind):
    return {"image": {"image/jpeg": {"schema": {"type": "string", "format": "binary"}},
                      "image/png": {"schema": {"type": "string", "format": "binary"}},
                      "image/webp": {"schema": {"type": "string", "format": "binary"}}},
            "pdf": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}},
            "video": {"video/mp4": {"schema": {"type": "string", "format": "binary"}}},
            "html": {"text/html": {"schema": {"type": "string"}}}}[kind]


def build_openapi():
    paths = {}
    tags_seen = []
    for e in E:
        o = {"operationId": op_id(e), "tags": [e["tag"]], "summary": e["summary"]}
        desc = e["description"] or ""
        meta = ["**Audience:** " + AUDIENCE_NOTE[e["audience"]] + (" — used by the England Orders Android app." if e["used_by_app"] else "")]
        if e["mw"]:
            meta.append("**Middleware:** `" + "`, `".join(e["mw"]) + "`")
        if not e["safe"]:
            meta.append("**Writes data.** Use test data or a local server; never change real customer orders, invoices or payments.")
        o["description"] = (desc + "\n\n" if desc else "") + "\n\n".join(meta)
        o["x-audience"] = e["audience"]
        o["x-used-by-england-orders-app"] = e["used_by_app"]
        if e["tag"] not in tags_seen:
            tags_seen.append(e["tag"])
        if e["params"]:
            o["parameters"] = copy.deepcopy(e["params"])
        a = e["auth"]
        if a in ("app", "admin", "customer"):
            o["security"] = [{AUTH_SCHEME[a]: []}]
        elif a in ("app_optional", "admin_optional", "customer_optional"):
            o["security"] = [{AUTH_SCHEME[a]: []}, {}]
        else:
            o["security"] = []
        if e["body"]:
            b = e["body"]
            ct = "application/json" if b["content"] == "json" else "multipart/form-data"
            o["requestBody"] = {"required": bool(b["schema"].get("required")), "content": {ct: {"schema": b["schema"]}}}
            if b["content"] == "json":
                o["requestBody"]["content"][ct]["example"] = b["example"]
            if b.get("description"):
                o["requestBody"]["description"] = b["description"]
        responses = {}
        okv = e["ok"]
        st = str(e["ok_status"])
        if okv and okv[0] in ("image", "pdf", "video", "html"):
            responses[st] = {"description": "File bytes." if okv[0] != "html" else "HTML health page.",
                             "content": media_response(okv[0])}
        elif okv and okv[0] == "deleted":
            responses[st] = {"description": "Deleted (also answered when the id does not exist).",
                             "content": {"application/json": {"schema": ref("Deleted"), "example": {"ok": True, "deleted": 1}}}}
        elif okv:
            sch, ex = okv
            c = {"schema": sch}
            if ex is not None:
                c["example"] = ex
            responses[st] = {"description": "Success.", "content": {"application/json": c}}
        for code, d, schema_name, example in e["errors"]:
            if schema_name is None:
                entry = {"description": d, "content": {"text/plain": {"schema": {"type": "string"}, "example": example}}}
            else:
                entry = {"description": d, "content": {"application/json": {"schema": ref(schema_name), "example": example}}}
            if code in responses:
                # several error causes share one status code: keep the first schema, list the extra cause
                responses[code]["description"] += " / " + d
                ex = responses[code]["content"].get("application/json", {})
                exs = ex.setdefault("examples", {})
                if "example" in ex:
                    exs["case1"] = {"value": ex.pop("example")}
                exs["case%d" % (len(exs) + 1)] = {"value": example}
            else:
                responses[code] = entry
        if e["path"].startswith("/app/") and "500" not in responses and not e["safe"]:
            responses["500"] = {"description": "Server error.", "content": {"application/json": {"schema": ref("AppError"), "example": {
                "error": True, "message": "Something went wrong on the server. Please try again.", "code": 500, "data": {"reason": "server_error"}}}}}
        o["responses"] = responses
        paths.setdefault(e["path"], {})[e["method"].lower()] = o

    tag_desc = {
        "System": "Health and root routes.",
        APPT + " – Auth": "Staff sign-in for the England Orders Android app. Admin-role accounts only.",
        APPT + " – Orders": "Website orders and ERP invoices in one list, plus delivery details.",
        APPT + " – ERP sales": "Read-only copies of Accountrix ERP invoices; delivery details and Builty stay in England.",
        APPT + " – Builty": "Builty (transport receipt) photos, front and back. Old photos are kept in history.",
        APPT + " – ERP link & sync": "Linking a website order to an ERP invoice and sending Builty photos to the ERP.",
        APPT + " – Notifications": "Staff inbox (England events).", APPT + " – Push devices": "FCM push registration.",
    }
    spec = {
        "openapi": "3.0.3",
        "info": {
            "title": "England Orders API",
            "version": VERSION,
            "description": (
                "API of **England by MT Traders** (englandwaly.com): the England Orders staff app, the public storefront, "
                "customer accounts and the website admin panel.\n\n"
                "### Two response envelopes\n"
                "* **England Orders app** (`/app/*`): `{error, message, code, data}`. Errors carry `data.reason` "
                "(e.g. `unauthenticated`, `validation_failed`, `order_mismatch`) and `data.fields` for validation.\n"
                "* **Website, customer and admin**: `{ok: true, ...}` on success and `{ok: false, error, fields?}` on errors "
                "(messages are in Roman Urdu).\n\n"
                "### Authentication\n"
                "Laravel Sanctum personal access tokens sent as `Authorization: Bearer <token>`. "
                "Get a staff app token from `POST /app/auth/login` (admin role only), an admin panel token from "
                "`POST /auth/admin/login`, a customer token from `POST /auth/customer/login`. Tokens never expire on their own; "
                "logging in again revokes the previous token of the same kind.\n\n"
                "Builty image URLs are **temporary signed URLs** (30 minutes) and need no header.\n\n"
                "### Caching\n"
                "Public catalogue GETs send `Cache-Control: max-age=15` and an ETag; personal and admin routes send `no-store`.\n\n"
                "### Safe testing\n"
                "Endpoints marked **Writes data** change real records on production. Use a local server, or a test "
                "product/category with `is_active=0`. Never place orders, change order status or upload Builty photos on real "
                "orders while testing.\n\n"
                "Generated from the live Laravel routes (" + str(len(E)) + " operations) on 24 Nov 2026."),
            "contact": {"name": "England by MT Traders", "url": "https://englandwaly.com"}},
        "servers": [{"url": SERVER_PROD, "description": "Production"},
                    {"url": SERVER_LOCAL, "description": "Local development (php artisan serve)"}],
        "tags": [{"name": t, **({"description": tag_desc[t]} if t in tag_desc else {})} for t in tags_seen],
        "paths": paths,
        "components": {
            "securitySchemes": {
                "StaffAppBearer": {"type": "http", "scheme": "bearer", "bearerFormat": "Sanctum",
                                   "description": "England Orders app token from POST /app/auth/login (admin role)."},
                "AdminBearer": {"type": "http", "scheme": "bearer", "bearerFormat": "Sanctum",
                                "description": "Admin panel token from POST /auth/admin/login (admin role required by the admin routes)."},
                "CustomerBearer": {"type": "http", "scheme": "bearer", "bearerFormat": "Sanctum",
                                   "description": "Customer token from POST /auth/customer/login, /register or /phone-login."}},
            "schemas": S}}
    return spec


def pm_url(e, base_var="{{base_url}}"):
    path = e["path"]
    raw_path = re.sub(r"\{(\w+)\}", lambda m: ":" + m.group(1), path)
    segs = [s for s in raw_path.split("/") if s]
    q = []
    for p in e["params"]:
        if p["in"] == "query":
            ex = p.get("example", p["schema"].get("default", ""))
            q.append({"key": p["name"], "value": "" if ex is None else str(ex), "description": p["description"],
                      "disabled": not p.get("required", False) and p["name"] not in ("tab", "page", "per_page", "pin")})
    var = []
    for p in e["params"]:
        if p["in"] == "path":
            ex = p.get("example")
            if ex is None and p["schema"].get("enum"):
                ex = p["schema"]["enum"][0]
            val = {"id": "{{order_id}}" if e["path"].startswith("/app/orders") else ("{{erp_sale_id}}" if e["path"].startswith("/app/erp-sales") else str(ex if ex is not None else "1")),
                   }.get(p["name"], str(ex if ex is not None else "1"))
            var.append({"key": p["name"], "value": val, "description": p["description"]})
    qs = "&".join(f'{x["key"]}={x["value"]}' for x in q if not x["disabled"])
    raw = base_var + raw_path + ("?" + qs if qs else "")
    url = {"raw": raw, "host": [base_var], "path": segs}
    if q:
        url["query"] = q
    if var:
        url["variable"] = var
    return url


def pm_tests(e):
    st = e["ok_status"]
    t = [f'pm.test("Status is {st}", function () {{ pm.response.to.have.status({st}); }});']
    okv = e["ok"]
    if okv and okv[0] in ("image", "pdf", "video", "html"):
        t.append('pm.test("Has a body", function () { pm.expect(pm.response.responseSize).to.be.above(0); });')
    elif e["path"].startswith("/app/"):
        t.append('pm.test("App envelope", function () { const j = pm.response.json();'
                 ' pm.expect(j).to.have.property("error", false); pm.expect(j).to.have.property("data"); });')
    else:
        t.append('pm.test("ok: true", function () { pm.expect(pm.response.json()).to.have.property("ok", true); });')
    if e["path"] == "/app/auth/login":
        t.append('if (pm.response.code === 200) { pm.environment.set("app_token", pm.response.json().data.token); }')
    if e["path"] == "/auth/admin/login":
        t.append('if (pm.response.code === 200) { pm.environment.set("admin_token", pm.response.json().token); }')
    if e["path"] in ("/auth/customer/login", "/auth/customer/phone-login", "/auth/customer/register"):
        t.append('if (pm.response.code < 300) { pm.environment.set("customer_token", pm.response.json().token); }')
    if e["path"] == "/app/orders":
        t.append('if (pm.response.code === 200) { const o = pm.response.json().data.orders || [];'
                 ' const w = o.find(x => x.origin === "website"); const r = o.find(x => x.origin === "erp");'
                 ' if (w) { pm.environment.set("order_id", String(w.id)); pm.environment.set("order_code", w.code); }'
                 ' if (r) { pm.environment.set("erp_sale_id", String(r.id)); pm.environment.set("erp_invoice_no", r.code); } }')
    return [{"listen": "test", "script": {"type": "text/javascript", "exec": t}}]


def pm_example_body(e):
    b = e["body"]
    if not b:
        return None
    if b["content"] == "json":
        ex = copy.deepcopy(b["example"])
        if isinstance(ex, dict) and "order_code" in ex:
            ex["order_code"] = "{{erp_invoice_no}}" if "/erp-sales/" in e["path"] else "{{order_code}}"
        return {"mode": "raw", "raw": json.dumps(ex, indent=2, ensure_ascii=False),
                "options": {"raw": {"language": "json"}}}
    fd = []
    for k, v in b["schema"]["properties"].items():
        if v.get("format") == "binary" or (v.get("type") == "array" and v.get("items", {}).get("format") == "binary"):
            fd.append({"key": k, "type": "file", "src": [], "description": v.get("description", "File"), "disabled": k not in b["schema"].get("required", [])})
        else:
            val = b["example"].get(k, "")
            if k == "order_code":
                val = "{{erp_invoice_no}}" if "/erp-sales/" in e["path"] else "{{order_code}}"
            fd.append({"key": k, "value": str(val), "type": "text", "description": v.get("description", ""),
                       "disabled": k not in b["example"] and k not in b["schema"].get("required", [])})
    return {"mode": "formdata", "formdata": fd}


def build_postman(spec):
    folders = {}
    order = []
    for e in E:
        o = spec["paths"][e["path"]][e["method"].lower()]
        req = {"method": e["method"], "header": [{"key": "Accept", "value": "application/json"}], "url": pm_url(e),
               "description": o["description"]}
        a = e["auth"]
        if a in ("app", "app_optional"):
            req["auth"] = {"type": "bearer", "bearer": [{"key": "token", "value": "{{app_token}}", "type": "string"}]}
        elif a in ("admin", "admin_optional"):
            req["auth"] = {"type": "bearer", "bearer": [{"key": "token", "value": "{{admin_token}}", "type": "string"}]}
        elif a in ("customer", "customer_optional"):
            req["auth"] = {"type": "bearer", "bearer": [{"key": "token", "value": "{{customer_token}}", "type": "string"}]}
        else:
            req["auth"] = {"type": "noauth"}
        body = pm_example_body(e)
        if body:
            req["body"] = body
            if body["mode"] == "raw":
                req["header"].append({"key": "Content-Type", "value": "application/json"})
        if a == "signed":
            req["description"] += ("\n\nOpen the `url` returned by a Builty response instead of building this request: "
                                   "the `expires` and `signature` values are made by the server.")
        item = {"name": ("[WRITE] " if not e["safe"] and e["method"] != "GET" else "") + e["method"] + " " + e["path"] + " — " + e["summary"],
                "request": req, "event": pm_tests(e)}
        okv = e["ok"]
        resp = o["responses"].get(str(e["ok_status"]), {})
        ex_json = resp.get("content", {}).get("application/json", {}).get("example")
        examples = []
        orig = {k: v for k, v in req.items() if k != "description"}
        if ex_json is not None:
            examples.append({"name": "Success " + str(e["ok_status"]), "originalRequest": copy.deepcopy(orig),
                             "status": "OK", "code": e["ok_status"], "_postman_previewlanguage": "json",
                             "header": [{"key": "Content-Type", "value": "application/json"}],
                             "body": json.dumps(ex_json, indent=2, ensure_ascii=False)})
        for code, d, schema_name, example in e["errors"][:3]:
            examples.append({"name": f"Error {code} — {d}"[:120], "originalRequest": copy.deepcopy(orig), "status": d[:40],
                             "code": int(code), "_postman_previewlanguage": "json" if schema_name else "text",
                             "header": [{"key": "Content-Type", "value": "application/json" if schema_name else "text/plain"}],
                             "body": json.dumps(example, indent=2, ensure_ascii=False) if schema_name else str(example)})
        if examples:
            item["response"] = examples
        top = e["tag"].split(" – ")[0]
        if top not in folders:
            folders[top] = {}
            order.append(top)
        folders[top].setdefault(e["tag"], []).append(item)
    items = []
    for top in order:
        subs = folders[top]
        if len(subs) == 1 and list(subs)[0] == top:
            items.append({"name": top, "item": subs[top]})
        else:
            items.append({"name": top, "item": [{"name": t.split(" – ", 1)[-1], "item": v} for t, v in subs.items()]})
    coll = {
        "info": {"_postman_id": "8d1b0a52-1c0e-4f6b-9a77-e9b2a1c0e824", "name": "England Orders API",
                 "description": spec["info"]["description"] + "\n\nSelect the **England Orders — Production** or **Local** "
                 "environment, then run `POST /app/auth/login` (staff app), `POST /auth/admin/login` or "
                 "`POST /auth/customer/login`: the test script stores the token in the environment. Requests named "
                 "**[WRITE]** change data — run them only against a local server or test records.",
                 "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json", "version": VERSION},
        "item": items,
        "auth": {"type": "noauth"},
        "variable": [{"key": "base_url", "value": SERVER_PROD, "description": "Overridden by the selected environment."}],
    }
    return coll


def build_envs():
    common = [("app_username", "", "default"), ("app_password", "", "secret"), ("app_token", "", "secret"),
              ("admin_username", "", "default"), ("admin_password", "", "secret"), ("admin_token", "", "secret"),
              ("customer_phone", "", "default"), ("customer_password", "", "secret"), ("customer_token", "", "secret"),
              ("profit_pin", "", "secret"), ("fcm_token", "", "secret"),
              ("order_id", "", "default"), ("order_code", "", "default"), ("erp_sale_id", "", "default"), ("erp_invoice_no", "", "default")]
    out = {}
    for key, name, url in [("production", "England Orders — Production", SERVER_PROD), ("local", "England Orders — Local", SERVER_LOCAL)]:
        out[key] = {"id": {"production": "3f2b6c1e-6a52-4d7e-9a3a-0b1d6a6e1001", "local": "3f2b6c1e-6a52-4d7e-9a3a-0b1d6a6e1002"}[key],
                    "name": name,
                    "values": [{"key": "base_url", "value": url, "type": "default", "enabled": True}]
                    + [{"key": k, "value": v, "type": t, "enabled": True} for k, v, t in common],
                    "_postman_variable_scope": "environment"}
    return out


def to_yaml(obj, indent=0):
    """Small YAML emitter (no external dependency) for JSON-compatible data."""
    sp = "  " * indent
    def scalar(v):
        if v is None:
            return "null"
        if v is True:
            return "true"
        if v is False:
            return "false"
        if isinstance(v, (int, float)):
            return json.dumps(v)
        return json.dumps(v, ensure_ascii=False)
    lines = []
    if isinstance(obj, dict):
        if not obj:
            return sp + "{}"
        for k, v in obj.items():
            key = json.dumps(str(k), ensure_ascii=False)
            if isinstance(v, (dict, list)) and v:
                lines.append(f"{sp}{key}:")
                lines.append(to_yaml(v, indent + 1))
            else:
                lines.append(f"{sp}{key}: " + (("{}" if isinstance(v, dict) else "[]") if isinstance(v, (dict, list)) else scalar(v)))
    elif isinstance(obj, list):
        for v in obj:
            if isinstance(v, (dict, list)) and v:
                inner = to_yaml(v, indent + 1)
                lines.append(f"{sp}- " + inner.lstrip())
            else:
                lines.append(f"{sp}- " + (("{}" if isinstance(v, dict) else "[]") if isinstance(v, (dict, list)) else scalar(v)))
    return "\n".join(lines)


def clean(o):
    """Drop empty `required` lists (OpenAPI 3.0 needs at least one item)."""
    if isinstance(o, dict):
        if o.get("required") == [] :
            del o["required"]
        for v in o.values():
            clean(v)
    elif isinstance(o, list):
        for v in o:
            clean(v)
    return o


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    spec = clean(build_openapi())
    with open(os.path.join(a.out, "openapi.json"), "w", encoding="utf-8") as f:
        json.dump(spec, f, indent=2, ensure_ascii=False)
        f.write("\n")
    with open(os.path.join(a.out, "openapi.yaml"), "w", encoding="utf-8") as f:
        f.write(to_yaml(spec) + "\n")
    with open(os.path.join(a.out, "england-orders-api.postman_collection.json"), "w", encoding="utf-8") as f:
        json.dump(build_postman(spec), f, indent=2, ensure_ascii=False)
        f.write("\n")
    for k, env in build_envs().items():
        with open(os.path.join(a.out, f"england-orders-{k}.postman_environment.json"), "w", encoding="utf-8") as f:
            json.dump(env, f, indent=2, ensure_ascii=False)
            f.write("\n")
    print(f"operations={len(E)} paths={len(spec['paths'])}")


if __name__ == "__main__":
    main()

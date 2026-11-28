# EO-17 — Camera capture restore

**Route:** `(background)`  
**Purpose:** If the OS kills the app during camera capture, reattach the photo on EO-09.

## APIs

**None.** Local only (temp file + navigation state).

On iOS, prefer keeping the capture in-process or restoring the pending `order id` / `side` / image file URL after relaunch, then continue EO-09 upload.

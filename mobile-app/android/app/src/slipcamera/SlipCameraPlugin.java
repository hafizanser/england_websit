package com.englandbymt.orders;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.FileUtils;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;

/**
 * Builty camera capture that survives Android closing the app while the camera is open (19 Nov 2026).
 *
 * The field bug: Builty → Camera → take photo → confirm, and the app restarted on its home screen with no photo.
 * The 18 Nov build took camera photos through the WebView's own file input, whose result cannot be handed back
 * once Android has destroyed the app's activity to free memory for the camera — a common case on phones with
 * little RAM and large camera sensors. The Capacitor Camera plugin survives that, but decodes the full-size photo
 * into memory first (48–108 MP → out of memory), which is why it was dropped for the camera in the first place.
 *
 * This plugin does neither: it asks the phone's camera app to write the JPEG straight into the app's cache
 * folder (FileProvider, no decoding here; the web code shrinks it as before), remembers that file in
 * SharedPreferences, and returns its path. If Android recreated the activity meanwhile, Capacitor delivers the
 * result to JavaScript as the "appRestoredResult" event, and {@link #pending} still finds the photo afterwards,
 * so the app can reopen the same order and attach it.
 */
@CapacitorPlugin(name = "SlipCamera", permissions = { @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }) })
public class SlipCameraPlugin extends Plugin {

    private static final String PREFS = "england_slip_camera";
    private static final String KEY_PATH = "pendingPath";
    private static final String KEY_AT = "pendingAt";
    private static final long MAX_AGE_MS = 6L * 60 * 60 * 1000; // a forgotten capture is not offered again after 6 h
    private static final String DIR = "slip-camera";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void capture(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionResult");
            return;
        }
        launch(call);
    }

    @PermissionCallback
    private void cameraPermissionResult(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            launch(call);
        } else {
            call.reject("Camera permission denied", "PERMISSION_DENIED");
        }
    }

    private void launch(PluginCall call) {
        try {
            File dir = new File(getContext().getCacheDir(), DIR);
            if (!dir.exists() && !dir.mkdirs()) {
                call.reject("Cannot prepare the photo file", "NO_FILE");
                return;
            }
            removeOld(dir, prefs().getString(KEY_PATH, null));
            File file = new File(dir, "builty-" + System.currentTimeMillis() + ".jpg");
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (intent.resolveActivity(getContext().getPackageManager()) == null) {
                call.reject("No camera app", "NO_CAMERA");
                return;
            }
            // commit(), not apply(): the file must be remembered before the camera opens, in case the app is closed.
            prefs().edit().putString(KEY_PATH, file.getAbsolutePath()).putLong(KEY_AT, System.currentTimeMillis()).commit();
            startActivityForResult(call, intent, "captured");
        } catch (Exception e) {
            call.reject("Camera could not be opened", "CAMERA_ERROR", e);
        }
    }

    @ActivityCallback
    private void captured(PluginCall call, ActivityResult result) {
        if (call == null) {
            return; // nothing to answer; pending() still finds a saved photo
        }
        File file = pendingFile();
        if (result.getResultCode() == Activity.RESULT_OK && file != null) {
            call.resolve(photo(file)); // kept until the web code calls clear() after using it
        } else {
            clearPending();
            call.reject("Camera closed without a photo", "CANCELLED");
        }
    }

    /** The last captured photo that the web code has not used yet (e.g. after Android restarted the app). */
    @PluginMethod
    public void pending(PluginCall call) {
        JSObject ret = new JSObject();
        File file = pendingFile();
        long at = prefs().getLong(KEY_AT, 0);
        if (file != null && System.currentTimeMillis() - at <= MAX_AGE_MS) {
            ret.put("photo", photo(file));
        } else {
            ret.put("photo", null);
        }
        call.resolve(ret);
    }

    /** Forget (and delete) the remembered photo once it has been used or abandoned. */
    @PluginMethod
    public void clear(PluginCall call) {
        clearPending();
        call.resolve();
    }

    private File pendingFile() {
        String path = prefs().getString(KEY_PATH, null);
        if (path == null) return null;
        File f = new File(path);
        return f.isFile() && f.length() > 0 ? f : null;
    }

    private JSObject photo(File file) {
        JSObject p = new JSObject();
        Uri u = Uri.fromFile(file);
        p.put("path", u.toString());
        p.put("webPath", FileUtils.getPortablePath(getContext(), bridge.getLocalUrl(), u));
        p.put("size", file.length());
        p.put("at", prefs().getLong(KEY_AT, 0));
        p.put("format", "jpeg");
        return p;
    }

    private void clearPending() {
        String path = prefs().getString(KEY_PATH, null);
        if (path != null) {
            File f = new File(path);
            if (f.exists()) f.delete();
        }
        prefs().edit().remove(KEY_PATH).remove(KEY_AT).commit();
    }

    /** Leftovers of earlier captures (never the one still remembered). */
    private void removeOld(File dir, String keep) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (keep != null && f.getAbsolutePath().equals(keep)) continue;
            if (System.currentTimeMillis() - f.lastModified() > MAX_AGE_MS) f.delete();
        }
    }
}

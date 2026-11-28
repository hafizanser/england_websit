package com.englandbymt.orders;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/**
 * Replaces the generated src/main/java/com/englandbymt/orders/MainActivity.java (an empty BridgeActivity,
 * excluded in app/build.gradle and left untouched on disk) so the Builty camera plugin is registered
 * (19 Nov 2026). Same class name and package: the launcher icon and AndroidManifest stay as they were.
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(SlipCameraPlugin.class); // must come before super.onCreate (Capacitor loads plugins there)
        super.onCreate(savedInstanceState);
    }
}

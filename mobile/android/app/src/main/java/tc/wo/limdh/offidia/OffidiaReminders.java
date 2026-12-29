package tc.wo.limdh.offidia;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONException;

/**
 * Reminder notifications (window.offidiaMobile.reminders in mobile/viewer.js). ReminderReceiver stores and shows them.
 * Event 'open' { doc, page, block }: a notification was tapped. It is kept until the web side listens.
 */
@CapacitorPlugin(name = "OffidiaReminders", permissions = @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class OffidiaReminders extends Plugin {
    @Override
    public void load() {
        ReminderReceiver.check(getContext()); // alarms are gone after a force stop
    }

    // BridgeActivity also passes the intent that started the app
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent == null || !ReminderReceiver.ACTION_OPEN.equals(intent.getAction())) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return; // reopened from recent apps, not tapped
        JSObject target = new JSObject();
        for (String key : new String[] { "doc", "page", "block" }) target.put(key, intent.getStringExtra(key));
        intent.setAction(Intent.ACTION_MAIN); // once only, also when the activity is created again
        notifyListeners("open", target, true);
    }

    private boolean asksPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU;
    }

    /** { on, allowed, canAsk (never asked yet), exact } */
    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("on", ReminderReceiver.isOn(getContext()));
        result.put("allowed", ReminderReceiver.allowed(getContext()));
        result.put("canAsk", asksPermission() && getPermissionState("notifications") == PermissionState.PROMPT);
        result.put("exact", ReminderReceiver.canBeExact(getContext()));
        call.resolve(result);
    }

    /** Asks for the notification permission where Android has one, then resolves like status() */
    @PluginMethod
    public void request(PluginCall call) {
        if (asksPermission() && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "requested");
        } else {
            status(call);
        }
    }

    @PermissionCallback
    private void requested(PluginCall call) {
        status(call);
    }

    @PluginMethod
    public void setOn(PluginCall call) {
        ReminderReceiver.setOn(getContext(), Boolean.TRUE.equals(call.getBoolean("on", true)));
        status(call);
    }

    /** The channel's name in the app's language, as the system settings show it */
    @PluginMethod
    public void setChannelName(PluginCall call) {
        ReminderReceiver.setChannelName(getContext(), call.getString("name", "Reminders"));
        call.resolve();
    }

    @PluginMethod
    public void known(PluginCall call) {
        JSObject result = new JSObject();
        result.put("stamps", ReminderReceiver.stamps(getContext()));
        call.resolve(result);
    }

    /** { id, stamp, items }: the reminders of one document. Without items the document is forgotten. */
    @PluginMethod
    public void put(PluginCall call) {
        String id = call.getString("id");
        if (id == null) {
            call.reject("A document id is required.");
            return;
        }
        try {
            ReminderReceiver.put(getContext(), id, call.getString("stamp", ""), call.getArray("items", null));
            call.resolve();
        } catch (JSONException exception) {
            call.reject(exception.getMessage());
        }
    }

    /** page: 'exact' for the "Alarms & reminders" access, otherwise the app's notification settings */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String id = getContext().getPackageName();
        Intent page;
        if ("exact".equals(call.getString("page")) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            page = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + id));
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            page = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, id);
        } else {
            page = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + id));
        }
        try {
            getContext().startActivity(page.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            call.resolve();
        } catch (ActivityNotFoundException missing) {
            call.reject("The system settings could not be opened.");
        }
    }
}

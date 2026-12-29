package tc.wo.limdh.offidia;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import java.util.Calendar;
import java.util.GregorianCalendar;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Date reminders as local notifications, also while the app is closed (issue #45). No server: everything stays on the device.
 *
 * The web side (OffidiaReminders) hands over the reminders of each library document. Only the earliest one has an alarm;
 * when it goes off, everything due is shown and the next alarm is set. Android drops alarms on reboot and app updates, and the
 * times change with the time zone, so those broadcasts come here too. Times are stored as wall-clock time for that reason.
 *
 * Preferences: docs = { documentId: { stamp, items: [{ key, page, block, when 'YYYY-MM-DDTHH:MM', before (minutes), title, text }] } },
 * shown = [tag] (already shown, or already past when first seen), on, channel (its name in the app's language).
 */
public class ReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "reminders";
    static final String ACTION_OPEN = "tc.wo.limdh.offidia.OPEN_REMINDER";
    private static final String ACTION_CHECK = "tc.wo.limdh.offidia.CHECK_REMINDERS";
    private static final String STORE = "offidia-reminders";
    private static final long WINDOW = 10 * 60000L; // the shortest window Android honors for an inexact alarm

    @Override
    public void onReceive(Context context, Intent intent) {
        check(context);
    }

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private static JSONObject docs(Context context) {
        try {
            return new JSONObject(store(context).getString("docs", "{}"));
        } catch (JSONException broken) {
            return new JSONObject();
        }
    }

    private static Set<String> shown(Context context) {
        return new HashSet<>(store(context).getStringSet("shown", new HashSet<>()));
    }

    private static JSONArray items(JSONObject docs, String id) {
        JSONObject doc = docs.optJSONObject(id);
        JSONArray items = doc == null ? null : doc.optJSONArray("items");
        return items == null ? new JSONArray() : items;
    }

    private static String tag(String id, JSONObject item) {
        return id + "|" + item.optString("key");
    }

    private static Set<String> tags(JSONObject docs) {
        Set<String> out = new HashSet<>();
        for (Iterator<String> ids = docs.keys(); ids.hasNext();) {
            String id = ids.next();
            JSONArray items = items(docs, id);
            for (int i = 0; i < items.length(); i++) out.add(tag(id, items.optJSONObject(i)));
        }
        return out;
    }

    /** When to remind, in the current time zone. -1 if the entry cannot be read. */
    private static long time(JSONObject item) {
        try {
            String when = item.getString("when");
            Calendar date = new GregorianCalendar(
                Integer.parseInt(when.substring(0, 4)), Integer.parseInt(when.substring(5, 7)) - 1, Integer.parseInt(when.substring(8, 10)),
                Integer.parseInt(when.substring(11, 13)), Integer.parseInt(when.substring(14, 16)));
            return date.getTimeInMillis() - item.optLong("before") * 60000L;
        } catch (JSONException | RuntimeException broken) {
            return -1;
        }
    }

    static boolean isOn(Context context) {
        return store(context).getBoolean("on", true);
    }

    static synchronized void setOn(Context context, boolean on) {
        JSONObject docs = docs(context);
        Set<String> shown = shown(context);
        if (on) markPast(docs, shown, null); // what came due while it was off stays quiet
        else for (String tag : tags(docs)) NotificationManagerCompat.from(context).cancel(tag, 1);
        store(context).edit().putBoolean("on", on).putStringSet("shown", shown).apply();
        check(context);
    }

    /** { documentId: stamp } of the documents whose reminders are stored */
    static synchronized JSONObject stamps(Context context) {
        JSONObject docs = docs(context), out = new JSONObject();
        for (Iterator<String> ids = docs.keys(); ids.hasNext();) {
            String id = ids.next();
            try {
                out.put(id, docs.optJSONObject(id).optString("stamp"));
            } catch (JSONException | RuntimeException skip) { /* read again from the document */ }
        }
        return out;
    }

    /** Replaces the reminders of one document; items null forgets the document. */
    static synchronized void put(Context context, String id, String stamp, JSONArray items) throws JSONException {
        JSONObject docs = docs(context);
        Set<String> before = tags(docs), shown = shown(context);
        if (items == null) docs.remove(id);
        else docs.put(id, new JSONObject().put("stamp", stamp).put("items", items));
        markPast(docs, shown, before);
        Set<String> alive = tags(docs);
        for (String tag : before) if (!alive.contains(tag)) NotificationManagerCompat.from(context).cancel(tag, 1); // confirmed, changed or deleted
        shown.retainAll(alive);
        store(context).edit().putString("docs", docs.toString()).putStringSet("shown", shown).apply();
        check(context);
    }

    /** Reminders already past when they first arrive (not in known) are not shown: the app's banner has them. */
    private static void markPast(JSONObject docs, Set<String> shown, Set<String> known) {
        long now = System.currentTimeMillis();
        for (Iterator<String> ids = docs.keys(); ids.hasNext();) {
            String id = ids.next();
            JSONArray items = items(docs, id);
            for (int i = 0; i < items.length(); i++) {
                String tag = tag(id, items.optJSONObject(i));
                if (time(items.optJSONObject(i)) <= now && (known == null || !known.contains(tag))) shown.add(tag);
            }
        }
    }

    /** Shows what is due and sets the alarm for the next one. */
    static synchronized void check(Context context) {
        PendingIntent main = alarm(context, 1), idle = alarm(context, 2);
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        alarms.cancel(main);
        alarms.cancel(idle);
        if (!isOn(context)) return;
        JSONObject docs = docs(context);
        Set<String> shown = shown(context);
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        boolean changed = false;
        for (Iterator<String> ids = docs.keys(); ids.hasNext();) {
            String id = ids.next();
            JSONArray items = items(docs, id);
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                long at = time(item);
                if (at < 0) continue;
                if (at > now) next = Math.min(next, at);
                else if (shown.add(tag(id, item))) {
                    changed = true;
                    show(context, id, item, at);
                }
            }
        }
        if (changed) store(context).edit().putStringSet("shown", shown).commit(); // the process may end right after an alarm
        if (next == Long.MAX_VALUE) return;
        if (canBeExact(context)) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, main);
                return;
            } catch (SecurityException revoked) { /* fall through to an inexact alarm */ }
        }
        // The window is on time while the device is in use, the other one also gets through while it sleeps (Doze). The later one finds nothing new.
        alarms.setWindow(AlarmManager.RTC_WAKEUP, next, WINDOW, main);
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, idle);
    }

    static boolean canBeExact(Context context) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.S
            || ((AlarmManager) context.getSystemService(Context.ALARM_SERVICE)).canScheduleExactAlarms();
    }

    private static PendingIntent alarm(Context context, int code) {
        return PendingIntent.getBroadcast(context, code, new Intent(context, ReminderReceiver.class).setAction(ACTION_CHECK),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void setChannelName(Context context, String name) {
        store(context).edit().putString("channel", name).apply();
        channel(context);
    }

    static void channel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        context.getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, store(context).getString("channel", "Reminders"), NotificationManager.IMPORTANCE_HIGH));
    }

    /** Whether a notification would be seen: the permission, the app's switch and the channel's switch in the system settings */
    static boolean allowed(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private static void show(Context context, String id, JSONObject item, long at) {
        channel(context);
        if (!allowed(context)) return;
        String tag = tag(id, item), text = item.optString("text");
        Intent open = new Intent(context, MainActivity.class).setAction(ACTION_OPEN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("doc", id).putExtra("page", item.optString("page")).putExtra("block", item.optString("block"));
        try {
            NotificationManagerCompat.from(context).notify(tag, 1, new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_reminder)
                .setContentTitle(item.optString("title"))
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setWhen(at).setShowWhen(true).setAutoCancel(true)
                .setContentIntent(PendingIntent.getActivity(context, tag.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
                .build());
        } catch (SecurityException denied) { /* the permission was withdrawn just now */ }
    }
}

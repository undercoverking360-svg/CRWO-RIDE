import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import type { SupabaseClient } from "@supabase/supabase-js";

let initialized = false;
let lastSavedToken: string | null = null;

export async function registerFcmPush(
  sb: SupabaseClient,
  userId: string,
  onIncomingRide?: (rideId?: string, serviceType?: string) => void
): Promise<void> {
  if (!Capacitor.isNativePlatform() || !userId) return;

  try {
    const perm = await PushNotifications.checkPermissions();
    let receive = perm.receive;
    if (receive === "prompt") {
      const req = await PushNotifications.requestPermissions();
      receive = req.receive;
    }
    if (receive !== "granted") return;

    await PushNotifications.createChannel({
      id: "crwo_ride_ring",
      name: "CRWO Incoming Rides",
      description: "High-priority alerts for nearby ride and parcel requests",
      importance: 5,
      visibility: 1,
      sound: "default",
      vibration: true,
    }).catch(() => {});

    if (!initialized) {
      initialized = true;

      await PushNotifications.addListener("registration", async (token) => {
        if (!token?.value || token.value === lastSavedToken) return;
        lastSavedToken = token.value;
        try {
          await sb
            .from("profiles")
            .update({
              fcm_token: token.value,
              fcm_token_updated_at: new Date().toISOString(),
            })
            .eq("id", userId);
        } catch {}
      });

      await PushNotifications.addListener("registrationError", () => {
        // Non-blocking: app continues with Realtime + fallback polling
      });

      await PushNotifications.addListener("pushNotificationReceived", (notification) => {
        const data = notification?.data as Record<string, string> | undefined;
        if ((data?.type === "incoming_ride" || data?.type === "incoming_parcel") && onIncomingRide) {
          const svc = data.service_type || (data.type === "incoming_parcel" ? "parcel" : "ride");
          onIncomingRide(data.ride_id, svc);
        }
      });

      await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
        const data = action?.notification?.data as Record<string, string> | undefined;
        if ((data?.type === "incoming_ride" || data?.type === "incoming_parcel") && onIncomingRide) {
          const svc = data.service_type || (data.type === "incoming_parcel" ? "parcel" : "ride");
          onIncomingRide(data.ride_id, svc);
        }
      });
    }

    await PushNotifications.register();
  } catch {
    // Non-blocking fallback
  }
}

export async function clearFcmToken(sb: SupabaseClient, userId?: string | null): Promise<void> {
  lastSavedToken = null;
  if (!userId) return;
  try {
    await sb
      .from("profiles")
      .update({
        fcm_token: null,
        fcm_token_updated_at: new Date().toISOString(),
      })
      .eq("id", userId);
  } catch {}
}
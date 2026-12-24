import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import type { SupabaseClient } from "@supabase/supabase-js";

let registeredFor: string | null = null;

export async function registerFoodFcmPush(
  sb: SupabaseClient,
  merchantId: string,
  onNewOrderPush: () => void
): Promise<void> {
  if (!Capacitor.isNativePlatform() || !merchantId) return;
  if (registeredFor === merchantId) return;
  registeredFor = merchantId;

  try {
    const perm = await PushNotifications.requestPermissions();
    if (perm.receive !== "granted") return;

    await PushNotifications.removeAllListeners();

    await PushNotifications.addListener("registration", async (token) => {
      if (token?.value) {
        await sb.from("merchants").update({ fcm_token: token.value }).eq("id", merchantId);
      }
    });

    await PushNotifications.addListener("pushNotificationReceived", () => {
      onNewOrderPush();
    });

    await PushNotifications.addListener("pushNotificationActionPerformed", () => {
      onNewOrderPush();
    });

    await PushNotifications.register();
  } catch {
    registeredFor = null;
  }
}

import type { SupabaseClient } from "@supabase/supabase-js";

// Firebase google-services.json is not yet registered for package in.crwo.kirana.
// Calling PushNotifications.register() without google-services.json causes a fatal native crash
// (IllegalStateException: Default FirebaseApp is not initialized).
// Realtime Supabase order alerts + siren + overlay work natively without FCM.
export async function registerFoodFcmPush(
  _sb: SupabaseClient,
  _merchantId: string,
  _onNewOrderPush: () => void
): Promise<void> {
  return;
}

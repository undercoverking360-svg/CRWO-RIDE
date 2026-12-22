// Supabase Edge Function: dispatch-ride-push
// Sends high-priority FCM HTTP v1 notifications ONLY to nearby eligible riders
// (fresh GPS <= 3 min, non-busy, matching vehicle_type & service_type mode).
//
// Required Supabase Edge Function Secrets:
//   FIREBASE_SERVICE_ACCOUNT_JSON  (JSON contents of Firebase Service Account key)
//   SUPABASE_URL                   (auto-provided)
//   SUPABASE_SERVICE_ROLE_KEY      (auto-provided)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToDer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function getGoogleAccessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${base64UrlEncode(new Uint8Array(sig))}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(`OAuth token failed: ${JSON.stringify(tokenJson)}`);
  }
  return tokenJson.access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const saRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!saRaw) {
      return new Response(
        JSON.stringify({ ok: false, error: "FIREBASE_SERVICE_ACCOUNT_JSON secret not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const sa = JSON.parse(saRaw) as ServiceAccount;
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json();
    const record = body.record ?? body;
    const rideId = String(record.id || "");
    const status = String(record.status || "");
    const vehicleType = String(record.vehicle_type || "bike");
    const serviceType = String(record.service_type || "ride").toLowerCase();
    const lat = Number(record.pickup_lat);
    const lng = Number(record.pickup_lng);
    const fare = record.fare_amount ?? "";
    const pickupAddr = String(record.pickup_address || "Nearby Pickup");
    const radiusKm = Math.min(5.0, Math.max(1.5, Number(body.radius_km ?? 5.0)));

    if (!rideId || status !== "searching" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return new Response(
        JSON.stringify({ ok: true, skipped: true, reason: "Not a valid searching ride" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: riders, error: rpcErr } = await supabase.rpc("get_nearby_rider_fcm_tokens", {
      p_lat: lat,
      p_lng: lng,
      p_vehicle: vehicleType,
      p_service_type: serviceType,
      p_radius_km: radiusKm,
    });
    if (rpcErr) throw rpcErr;

    if (!riders || riders.length === 0) {
      return new Response(
        JSON.stringify({ ok: true, sent: 0, message: "No eligible nearby riders with FCM token" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const accessToken = await getGoogleAccessToken(sa);
    const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
    const title = serviceType === "parcel" ? "New CRWO Parcel Request!" : "New CRWO Ride Request!";
    const notifBody = `Fare: ₹${fare} • ${pickupAddr}`;

    let sent = 0;
    let failed = 0;
    const invalidRiderIds: string[] = [];

    await Promise.all(
      riders.map(async (r: { rider_id: string; fcm_token: string; distance_km: number }) => {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: r.fcm_token,
              android: {
                priority: "HIGH",
                ttl: "30s",
                notification: {
                  channel_id: "crwo_ride_ring",
                  sound: "default",
                  default_vibrate_timings: true,
                  notification_priority: "PRIORITY_MAX",
                },
              },
              notification: {
                title,
                body: notifBody,
              },
              data: {
                type: "incoming_ride",
                ride_id: rideId,
                vehicle_type: vehicleType,
                service_type: serviceType,
                distance_km: String(r.distance_km ?? ""),
              },
            },
          }),
        });
        if (res.ok) {
          sent++;
        } else {
          failed++;
          const txt = await res.text();
          if (txt.includes("UNREGISTERED") || txt.includes("INVALID_ARGUMENT")) {
            invalidRiderIds.push(r.rider_id);
          }
        }
      })
    );

    if (invalidRiderIds.length > 0) {
      await supabase
        .from("profiles")
        .update({ fcm_token: null, fcm_token_updated_at: new Date().toISOString() })
        .in("id", invalidRiderIds);
    }

    return new Response(
      JSON.stringify({ ok: true, sent, failed, cleared_stale_tokens: invalidRiderIds.length }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

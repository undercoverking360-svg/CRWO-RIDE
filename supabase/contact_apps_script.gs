/**
 * CRWO — Free ₹0 Direct Gmail Forwarder (Google Apps Script)
 *
 * Setup (2 minutes, logged in as crwosupport@gmail.com):
 * 1. Go to https://script.google.com -> New project
 * 2. Paste this entire code and click Save
 * 3. Click Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me (crwosupport@gmail.com)
 *    - Who has access: Anyone
 * 4. Copy the Web App URL (https://script.google.com/macros/s/.../exec)
 * 5. Add it to .env.local as:
 *    GOOGLE_SHEET_WEBHOOK_URL=https://script.google.com/macros/s/.../exec
 * 6. Restart `npm run dev` — every Contact Us message arrives directly in Gmail!
 */
function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || "{}");
    var recipient = data.to || "crwosupport@gmail.com";

    if (data.target === "contact") {
      var subject = "[CRWO Contact] " + (data.topic || "Support") + " — " + (data.name || "User");
      var body =
        "New message from CRWO Contact Us form:\n\n" +
        "Name: " + (data.name || "") + "\n" +
        "Email: " + (data.email || "") + "\n" +
        "Topic: " + (data.topic || "General Support") + "\n" +
        "Received At: " + (data.received_at || new Date().toISOString()) + "\n\n" +
        "Message:\n" + (data.message || "");

      MailApp.sendEmail({
        to: recipient,
        replyTo: data.email || recipient,
        subject: subject,
        body: body,
      });

      return ContentService
        .createTextOutput(JSON.stringify({ ok: true, emailed: recipient }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, target: data.target || "unknown" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

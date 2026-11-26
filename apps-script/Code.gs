/**
 * KCreation Studio - Free Customer Email Sender via Google Apps Script
 *
 * Deploy as a Google Apps Script Web App under Kian's Gmail account:
 * - Execute as: Me (kianmata1301@gmail.com)
 * - Who has access: Anyone
 * - Script Properties: KCREATION_SECRET = <matching APPS_SCRIPT_SECRET in Cloudflare>
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const data = JSON.parse(raw);
    const props = PropertiesService.getScriptProperties();
    const expectedSecret = props.getProperty('KCREATION_SECRET') || '';

    if (!expectedSecret || data.secret !== expectedSecret) {
      return jsonOut({ ok: false, error: 'Unauthorized request.' });
    }

    const to = String(data.to || '').trim();
    const subject = String(data.subject || '').trim();
    const htmlBody = String(data.html || '').trim();
    const textBody = String(data.text || '').trim() || 'Please view this email in an HTML-capable mail client.';
    const senderName = String(data.senderName || 'KCreation Studio').trim();

    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return jsonOut({ ok: false, error: 'Invalid recipient email address.' });
    }
    if (!subject || !htmlBody) {
      return jsonOut({ ok: false, error: 'Subject and HTML body are required.' });
    }

    MailApp.sendEmail({
      to: to,
      subject: subject,
      body: textBody,
      htmlBody: htmlBody,
      name: senderName,
    });

    return jsonOut({
      ok: true,
      remainingDailyQuota: MailApp.getRemainingDailyQuota(),
    });
  } catch (err) {
    return jsonOut({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function jsonOut(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

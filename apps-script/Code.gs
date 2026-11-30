/**
 * KCreation Studio - Free Customer Email Sender via Google Apps Script
 *
 * Deploy as a Google Apps Script Web App under Kian's Gmail account:
 * - Execute as: Me (kianmata1301@gmail.com)
 * - Who has access: Anyone
 * - Script Properties: KCREATION_SECRET = <matching APPS_SCRIPT_SECRET in Cloudflare>
 */
function constantTimeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) {
    const ca = i < sa.length ? sa.charCodeAt(i) : 0;
    const cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0 && sa.length > 0;
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw || raw.length > 450000) {
      return jsonOut({ ok: false, error: 'Invalid email payload.' });
    }
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return jsonOut({ ok: false, error: 'Invalid email payload.' });
    }
    const props = PropertiesService.getScriptProperties();
    const expectedSecret = props.getProperty('KCREATION_SECRET') || '';

    if (!constantTimeEqual(data.secret, expectedSecret)) {
      return jsonOut({ ok: false, error: 'Unauthorized request.' });
    }

    const to = String(data.to || '').trim();
    const subject = String(data.subject || '').trim();
    const htmlBody = String(data.html || '').trim();
    const textBody = String(data.text || '').trim() || 'Please view this email in an HTML-capable mail client.';
    const senderName = (props.getProperty('KCREATION_SENDER_NAME') || 'Kian Carlos Mata (KCreation)').trim();
    const replyTo = (props.getProperty('KCREATION_REPLY_TO') || 'kianmata1301@gmail.com').trim();

    if (to.length > 160 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) {
      return jsonOut({ ok: false, error: 'Invalid recipient email address.' });
    }
    if (!subject || subject.length > 200 || /[\r\n]/.test(subject) || !htmlBody || htmlBody.length > 50000 || textBody.length > 20000) {
      return jsonOut({ ok: false, error: 'Invalid email payload.' });
    }

    GmailApp.sendEmail(to, subject, textBody, {
      htmlBody: htmlBody,
      name: senderName,
      replyTo: replyTo,
    });

    let remainingDailyQuota = null;
    try {
      remainingDailyQuota = MailApp.getRemainingDailyQuota();
    } catch (_) {}

    return jsonOut({
      ok: true,
      remainingDailyQuota: remainingDailyQuota,
    });
  } catch (err) {
    console.error(err);
    return jsonOut({
      ok: false,
      error: 'Failed to send email.',
    });
  }
}

function jsonOut(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function authorizeGmail() {
  const me = Session.getActiveUser().getEmail();
  GmailApp.sendEmail(
    me,
    'KCreation Gmail Authorization Test',
    'Your KCreation Apps Script GmailApp sender is now authorized and ready.'
  );
}

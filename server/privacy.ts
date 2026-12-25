// Privacy policy page, served publicly at /privacy (the link used in the app and on the Play Store / App Store).
// Set CLINIC_CONTACT (an email address or phone number) to show how patients can reach the clinic.
const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]!));

export const PRIVACY_UPDATED = "25 December 2026";

export const PRIVACY_HTML = (contact: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy policy · Trimurti Clinic</title>
<style>
body{font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f2a44;background:#f3f8fd;margin:0;line-height:1.6}
header{background:#1D7FD1;color:#fff;padding:28px 20px 24px}
header h1{margin:0;font-size:24px}header p{margin:4px 0 0;opacity:.85;font-size:14px}
main{max-width:720px;margin:0 auto;padding:8px 20px 40px}
h2{font-size:17px;margin:26px 0 6px;color:#1D7FD1}
ul{padding-left:20px}li{margin:4px 0}
.card{background:#fff;border-radius:14px;padding:4px 18px 10px;margin-top:16px;box-shadow:0 2px 10px rgba(15,42,68,.06)}
small{color:#5b7089}
</style></head><body>
<header><h1>Privacy policy</h1><p>Trimurti Clinic app · last updated ${PRIVACY_UPDATED}</p></header>
<main><div class="card">
<p>This policy explains what the Trimurti Clinic app collects, why, and what you can do about it. The app is run by Trimurti Clinic
(General | Ayurved | Homeopathy) to let patients book appointments and follow the live queue, and to let clinic staff run the day.
We follow India's Digital Personal Data Protection Act, 2023.</p>

<h2>What we collect</h2>
<ul>
<li><b>Your account:</b> your name and 10-digit mobile number.</li>
<li><b>Family members you add:</b> name, age, gender, and the health details you choose to give: allergies, blood pressure,
sugar (diabetes), recent major operation and other notes.</li>
<li><b>Appointments:</b> who the visit is for, the date and time slot, the reason, your token number and visit status.</li>
<li><b>Staff accounts:</b> name, mobile number and role (doctor or reception).</li>
</ul>

<h2>What stays on your phone</h2>
<ul>
<li><b>Your location.</b> If you tap "Use my location", the app uses it on your phone to work out travel time to the clinic and
when to leave home. Your location is <b>never sent to our server</b> or anyone else. You can turn location access off in your phone settings.</li>
<li><b>Reminders</b> are scheduled by the app on your phone. Your language choice and travel settings are also kept on your phone.</li>
</ul>

<h2>Why we use it</h2>
<ul>
<li>To book, manage and cancel your appointments and show your place in the queue.</li>
<li>To let the doctor see the health details you gave before your visit, so they can treat you safely.</li>
<li>To send you a one-time login code by SMS.</li>
</ul>
<p>We do not sell your data, show ads, or use your data for marketing.</p>

<h2>Who can see it</h2>
<ul>
<li><b>The doctor and the clinic's reception staff</b> can see the appointments and the health details of the person booked.</li>
<li><b>Other patients</b> see only token numbers in the queue, never your name, mobile number or health details.</li>
<li><b>Service providers</b> that run the app for us: Neon (database and server, hosted in Singapore) and our SMS provider,
which receives only your mobile number and the login code. They may use the data only to provide their service to us.</li>
<li>We share data with authorities only if the law requires it.</li>
</ul>

<h2>How long we keep it</h2>
<p>We keep your account and family details while you use the app. Login codes expire after 5 minutes and are deleted once used.
When you delete your account, your login and family list are removed straight away, open bookings are cancelled,
and your name and mobile number are removed from past visits.</p>

<h2>Your choices and rights</h2>
<ul>
<li><b>See and correct:</b> you can view and edit your family members and health details in the app at any time.</li>
<li><b>Delete:</b> in the app, open <b>Account → Delete my account</b>. You can also ask at the clinic reception${contact ? " or contact us below" : ""}, and we will delete it for you.</li>
<li><b>Children:</b> a parent or guardian adds and manages family members under 18 from their own account.</li>
<li>If you have a concern about your data, tell us first. You may also complain to the Data Protection Board of India.</li>
</ul>

<h2>Security</h2>
<p>Data travels over encrypted connections (HTTPS). Passwords are stored only as secure hashes, and each person sees only what their role allows.</p>

<h2>Contact</h2>
<p>${contact ? `Trimurti Clinic · ${esc(contact)}` : "Please ask at the Trimurti Clinic reception desk."}</p>
<p><small>We may update this policy. The date at the top shows the latest version, and we will tell you in the app about important changes.</small></p>
</div></main></body></html>`;

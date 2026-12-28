// The email to old Volunteers about the new app. Nish approves the wording before it is sent.

export const SUBJECT = 'The new ZeroPlastic app is here, and your old marks count';
const PREVIEW = 'Sign in with this email address to find your old projects and marks.';
const IPHONE = 'https://apps.apple.com/app/id6450773604';
const ANDROID = 'https://play.google.com/store/apps/details?id=lk.zeroplastic';

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Old names were typed by hand: "KAMAL" and "kamal" become "Kamal", and anything odd becomes "Volunteer". */
export function greetingName(firstName: string): string {
  const name = firstName.trim().split(/\s+/)[0] ?? '';
  if (!/^\p{L}[\p{L}\p{M}'’-]{2,24}$/u.test(name)) return 'Volunteer';
  return name === name.toUpperCase() || name === name.toLowerCase() ? name[0].toUpperCase() + name.slice(1).toLowerCase() : name;
}

export function inviteEmail(firstName: string, unsubscribeUrl: string) {
  const name = greetingName(firstName);
  const text = `Dear ${name},

Thank you for being a ZeroPlastic Volunteer. We have a new app, ZeroPlastic One, and we would love to see you in it.

If you joined projects through our old app, your marks still count towards your total, your level and your certificate.

How to start

1. Get the app. If you still have the old ZeroPlastic app, just update it.
   iPhone: ${IPHONE}
   Android: ${ANDROID}
2. Sign in with this email address, so that we can match you with your old record.
3. Choose your club and join your next project.

If your old marks don't appear, reply to this email and we will help you.

The app is for people aged 13 and over. If you are under 18, please ask a parent or guardian before you use it.

Together for a world without plastic pollution,
The ZeroPlastic team

You are receiving this email because you registered in the old ZeroPlastic app. If you don't want emails like this, unsubscribe here. You don't need to sign in.
${unsubscribeUrl}
`;
  const p = (html: string) => `<p style="margin:0 0 16px">${html}</p>`;
  const button = (url: string, label: string) =>
    `<a href="${url}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;border-radius:8px;background:#0b2a4a;color:#ffffff;font-weight:bold;text-decoration:none">${label}</a>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${SUBJECT}</title></head>
<body style="margin:0;background:#f3f5f7">
<div style="display:none;max-height:0;overflow:hidden">${PREVIEW}</div>
<div style="max-width:560px;margin:0 auto;padding:32px 24px;background:#ffffff;color:#1d2733;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5">
${p(`Dear ${escape(name)},`)}
${p('Thank you for being a ZeroPlastic Volunteer. We have a new app, <strong>ZeroPlastic One</strong>, and we would love to see you in it.')}
${p('If you joined projects through our old app, your marks still count towards your total, your level and your certificate.')}
<p style="margin:0 0 8px;font-weight:bold">How to start</p>
<ol style="margin:0 0 16px;padding-left:22px">
<li style="margin-bottom:8px">Get the app. If you still have the old ZeroPlastic app, just update it.<br><span style="display:block;padding-top:8px">${button(IPHONE, 'Get it for iPhone')}${button(ANDROID, 'Get it for Android')}</span></li>
<li style="margin-bottom:8px">Sign in with <strong>this email address</strong>, so that we can match you with your old record.</li>
<li>Choose your club and join your next project.</li>
</ol>
${p("If your old marks don't appear, reply to this email and we will help you.")}
${p('The app is for people aged 13 and over. If you are under 18, please ask a parent or guardian before you use it.')}
${p('Together for a world without plastic pollution,<br>The ZeroPlastic team')}
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #d9dfe5;color:#5b6875;font-size:13px">You are receiving this email because you registered in the old ZeroPlastic app. If you don't want emails like this, <a href="${escape(unsubscribeUrl)}" style="color:#5b6875">unsubscribe here</a>. You don't need to sign in.</p>
</div></body></html>`;
  return { subject: SUBJECT, text, html };
}

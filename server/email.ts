import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.SMTP_EMAIL,
    pass: process.env.SMTP_APP_PASSWORD,
  },
});

export async function sendPasswordResetEmail(
  to: string,
  resetLink: string,
  username: string
): Promise<boolean> {
  try {
    await transporter.sendMail({
      from: `"Otiqo Share" <${process.env.SMTP_EMAIL}>`,
      to,
      subject: "Reset Your Password - Otiqo Share",
      html: `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background:#f8fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafb;padding:40px 20px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
        <tr><td style="background:#0D9488;padding:32px 24px;text-align:center;">
          <h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;">Otiqo Share</h1>
        </td></tr>
        <tr><td style="padding:32px 24px;">
          <h2 style="margin:0 0 8px;font-size:20px;color:#0f172a;">Password Reset</h2>
          <p style="margin:0 0 24px;color:#64748b;font-size:15px;line-height:1.6;">
            Hi <strong>${username}</strong>, we received a request to reset your password. Click the button below to create a new password.
          </p>
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr><td align="center">
              <a href="${resetLink}" style="display:inline-block;background:#0D9488;color:#ffffff;text-decoration:none;padding:14px 32px;border-radius:12px;font-size:16px;font-weight:600;">
                Reset Password
              </a>
            </td></tr>
          </table>
          <p style="margin:24px 0 0;color:#94a3b8;font-size:13px;line-height:1.5;">
            This link expires in 1 hour. If you didn't request this, you can safely ignore this email.
          </p>
          <p style="margin:16px 0 0;color:#94a3b8;font-size:12px;word-break:break-all;">
            ${resetLink}
          </p>
        </td></tr>
        <tr><td style="padding:20px 24px;border-top:1px solid #e2e8f0;text-align:center;">
          <p style="margin:0;color:#94a3b8;font-size:12px;">&copy; Otiqo Share. All rights reserved.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
    });
    return true;
  } catch (error) {
    console.error("Failed to send reset email:", error);
    return false;
  }
}

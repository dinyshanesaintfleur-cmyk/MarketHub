function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character]);
}

export async function sendPasswordResetEmail(
  { apiKey, from, to, displayName, resetUrl },
) {
  if (!apiKey || !from) {
    throw new Error("Password recovery email is not configured.");
  }
  const safeName = escapeHtml(displayName || "");
  const safeUrl = escapeHtml(resetUrl);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Réinitialise ton mot de passe Rinivo",
      text: `Bonjour${
        displayName ? ` ${displayName}` : ""
      },\n\nPour choisir un nouveau mot de passe Rinivo, ouvre ce lien dans les 30 prochaines minutes :\n${resetUrl}\n\nSi tu n’as pas demandé ce changement, ignore ce message.`,
      html:
        `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#26352a;max-width:560px;margin:auto"><p>Bonjour${
          safeName ? ` ${safeName}` : ""
        },</p><p>Tu as demandé à réinitialiser ton mot de passe Rinivo.</p><p><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#214d39;color:#fff;text-decoration:none;border-radius:6px">Choisir un nouveau mot de passe</a></p><p>Ce lien expire dans 30 minutes et ne peut être utilisé qu’une seule fois.</p><p>Si tu n’as pas demandé ce changement, ignore ce message.</p></div>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error("Password recovery email provider rejected the request.");
  }
}

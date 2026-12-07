const { jsonResponse, requireStaff, supabaseRequest } = require("../../lib/booking-portal");
const { parseEnquiry } = require("../../lib/enquiry-management");
const { getZohoConfig, getZohoAccessToken, zohoGet, extractEnquiry } = require("../../lib/zoho-mail");

async function alreadyImported(settings, sourceExternalId) {
    const query = new URLSearchParams({
        select: "id,name,email,source_external_id",
        source: "eq.email",
        source_external_id: `eq.${sourceExternalId}`,
        limit: "1"
    });
    const matches = await supabaseRequest(settings, `customer_enquiries?${query}`);
    return matches?.[0] || null;
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "POST"].includes(req.method)) {
        res.setHeader("Allow", "GET, POST");
        return jsonResponse(res, 405, { error: "Method not allowed." });
    }

    let staff;
    try {
        staff = await requireStaff(req, res);
    } catch (error) {
        console.error("Email import authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;

    const config = getZohoConfig();
    if (req.method === "GET") {
        return jsonResponse(res, 200, { configured: config.configured });
    }
    if (!config.configured) {
        return jsonResponse(res, 503, { error: "Mailbox import is not configured yet. Add the Zoho Mail settings in Vercel." });
    }

    try {
        const accessToken = await getZohoAccessToken(config);
        const list = await zohoGet(config, accessToken, `accounts/${encodeURIComponent(config.accountId)}/messages/view`, {
            folderId: config.folderId,
            start: 1,
            limit: 20,
            status: "all",
            sortBy: "date",
            sortorder: "false",
            includesent: "false"
        });
        const messages = Array.isArray(list.data) ? list.data : [];
        const outcome = { imported: 0, duplicates: 0, skipped: 0, failed: 0, reviewRequired: 0 };

        for (const message of messages) {
            if (!message.messageId || !message.folderId) {
                outcome.skipped += 1;
                continue;
            }
            try {
                const existing = await alreadyImported(staff.settings, String(message.messageId));
                if (existing) {
                    outcome.duplicates += 1;
                    continue;
                }

                const contentResponse = await zohoGet(
                    config,
                    accessToken,
                    `accounts/${encodeURIComponent(config.accountId)}/folders/${encodeURIComponent(message.folderId)}/messages/${encodeURIComponent(message.messageId)}/content`
                );
                const extracted = extractEnquiry(message, contentResponse.data?.content || "");
                if (!extracted.email && !extracted.phone) {
                    outcome.skipped += 1;
                    continue;
                }
                const parsed = parseEnquiry(extracted);
                if (parsed.errors.length) {
                    outcome.skipped += 1;
                    continue;
                }
                try {
                    await supabaseRequest(staff.settings, "customer_enquiries", {
                        method: "POST",
                        headers: { Prefer: "return=minimal" },
                        body: JSON.stringify({
                            ...parsed.data,
                            dedupe_key: parsed.dedupeKey,
                            created_by: staff.email,
                            updated_by: staff.email
                        })
                    });
                    outcome.imported += 1;
                    outcome.reviewRequired += 1;
                } catch (error) {
                    if (error.code === "23505") outcome.duplicates += 1;
                    else throw error;
                }
            } catch (error) {
                outcome.failed += 1;
                console.error("A Zoho message could not be imported.", { messageId: String(message.messageId), error: error.message });
            }
        }

        return jsonResponse(res, 200, {
            outcome,
            message: `Mailbox check complete: ${outcome.imported} imported for staff review, ${outcome.duplicates} already imported.`
        });
    } catch (error) {
        console.error("Zoho mailbox import failed.", error);
        return jsonResponse(res, 502, { error: error.message || "Mailbox import failed. Check the Zoho connection and try again." });
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "10kb" } } };

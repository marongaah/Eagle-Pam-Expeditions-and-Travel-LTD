const {
    jsonResponse,
    requireStaff,
    supabaseRequest
} = require("../../lib/booking-portal");
const { STATUSES, parseEnquiry } = require("../../lib/enquiry-management");

const SELECT_FIELDS = "id,created_at,updated_at,name,email,phone,country,destination,travel_start_date,travel_end_date,dates_flexible,adults,children,budget_amount,budget_currency,accommodation_preference,special_requests,safari_interests,original_message,source,source_external_id,status";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getByDedupeKey(settings, dedupeKey, excludeId = "") {
    const params = new URLSearchParams({ select: "id,name,email,phone,destination,created_at", dedupe_key: `eq.${dedupeKey}`, limit: "1" });
    if (excludeId) params.set("id", `neq.${excludeId}`);
    return supabaseRequest(settings, `customer_enquiries?${params}`);
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "POST", "PATCH"].includes(req.method)) {
        res.setHeader("Allow", "GET, POST, PATCH");
        return jsonResponse(res, 405, { error: "Method not allowed." });
    }

    let staff;
    try {
        staff = await requireStaff(req, res);
    } catch (error) {
        console.error("Staff enquiry authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;

    if (req.method === "GET") {
        const params = new URLSearchParams({ select: SELECT_FIELDS, order: "created_at.desc", limit: "200" });
        const status = typeof req.query?.status === "string" ? req.query.status : "";
        if (status && STATUSES.has(status)) params.set("status", `eq.${status}`);
        try {
            const enquiries = await supabaseRequest(staff.settings, `customer_enquiries?${params}`);
            return jsonResponse(res, 200, { enquiries, staffEmail: staff.email });
        } catch (error) {
            console.error("Staff enquiries could not be loaded.", error);
            return jsonResponse(res, 503, { error: "Enquiries could not be loaded. Apply the staff portal database migration and try again." });
        }
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const parsed = parseEnquiry(body);
    if (parsed.errors.length) return jsonResponse(res, 400, { error: parsed.errors[0], errors: parsed.errors });

    if (req.method === "POST") {
        try {
            const duplicates = await getByDedupeKey(staff.settings, parsed.dedupeKey);
            if (duplicates?.[0]) {
                return jsonResponse(res, 409, {
                    error: "A matching enquiry already exists. Review the existing record before adding another.",
                    duplicate: duplicates[0]
                });
            }
            const inserted = await supabaseRequest(staff.settings, "customer_enquiries", {
                method: "POST",
                headers: { Prefer: "return=representation" },
                body: JSON.stringify({ ...parsed.data, dedupe_key: parsed.dedupeKey, created_by: staff.email, updated_by: staff.email })
            });
            return jsonResponse(res, 201, { enquiry: inserted?.[0] || null, message: "Enquiry saved." });
        } catch (error) {
            if (error.code === "23505") {
                const duplicate = await getByDedupeKey(staff.settings, parsed.dedupeKey).catch(() => []);
                return jsonResponse(res, 409, { error: "A matching enquiry already exists.", duplicate: duplicate[0] || null });
            }
            console.error("Staff enquiry could not be created.", error);
            return jsonResponse(res, 503, { error: "Enquiry could not be saved. Please try again." });
        }
    }

    if (!UUID.test(body.id || "")) return jsonResponse(res, 400, { error: "Select a valid enquiry to update." });
    const status = typeof body.status === "string" && STATUSES.has(body.status) ? body.status : parsed.data.status;
    try {
        const duplicates = await getByDedupeKey(staff.settings, parsed.dedupeKey, body.id);
        if (duplicates?.[0]) {
            return jsonResponse(res, 409, { error: "These details match another enquiry. Review both records before saving." });
        }
        const params = new URLSearchParams({ id: `eq.${body.id}` });
        const updated = await supabaseRequest(staff.settings, `customer_enquiries?${params}`, {
            method: "PATCH",
            headers: { Prefer: "return=representation" },
            body: JSON.stringify({ ...parsed.data, status, dedupe_key: parsed.dedupeKey, updated_by: staff.email, updated_at: new Date().toISOString() })
        });
        if (!updated?.length) return jsonResponse(res, 404, { error: "This enquiry could not be found." });
        return jsonResponse(res, 200, { enquiry: updated[0], message: "Enquiry updated." });
    } catch (error) {
        if (error.code === "23505") return jsonResponse(res, 409, { error: "These details match another enquiry. Review both records before saving." });
        console.error("Staff enquiry could not be updated.", error);
        return jsonResponse(res, 503, { error: "Enquiry could not be updated. Please try again." });
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "30kb" } } };

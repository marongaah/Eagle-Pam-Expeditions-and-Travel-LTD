const { randomUUID } = require("node:crypto");
const { jsonResponse, requireStaff, supabaseRequest } = require("../../lib/booking-portal");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BUCKET = "safari-proposals";

function storageHeaders(settings, json = false) {
    const headers = { apikey: settings.supabaseServiceRoleKey };
    if (!settings.supabaseServiceRoleKey.startsWith("sb_")) headers.Authorization = `Bearer ${settings.supabaseServiceRoleKey}`;
    if (json) headers["Content-Type"] = "application/json";
    return headers;
}

async function signPath(settings, path) {
    const response = await fetch(`${settings.supabaseUrl}/storage/v1/object/sign/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
        method: "POST", headers: storageHeaders(settings, true), body: JSON.stringify({ expiresIn: 7 * 24 * 60 * 60 })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.signedURL) throw new Error("A secure proposal download link could not be created.");
    return data.signedURL.startsWith("http") ? data.signedURL : `${settings.supabaseUrl}/storage/v1${data.signedURL}`;
}

async function uploadUrl(settings, path) {
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const response = await fetch(`${settings.supabaseUrl}/storage/v1/object/upload/sign/${BUCKET}/${encodedPath}`, {
        method: "POST", headers: storageHeaders(settings)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.token) throw new Error("A secure upload link could not be created. Check Supabase Storage setup.");
    const endpoint = data.signedURL || data.url || `/object/upload/sign/${BUCKET}/${encodedPath}`;
    const base = endpoint.startsWith("http") ? endpoint : `${settings.supabaseUrl}/storage/v1${endpoint}`;
    const separator = base.includes("?") ? "&" : "?";
    return { token: data.token, uploadUrl: `${base}${separator}token=${encodeURIComponent(data.token)}` };
}

async function saveProposalRecord(settings, staffEmail, parent, version, storagePath, totalPrice, currency) {
    const existingQuery = new URLSearchParams({ select: "id", itinerary_id: `eq.${parent.id}`, itinerary_version: `eq.${version}`, limit: "1" });
    const existing = (await supabaseRequest(settings, `safari_proposals?${existingQuery}`))?.[0];
    const body = { private_pdf_path: storagePath, total_price: totalPrice, currency: currency || null, updated_by: staffEmail, updated_at: new Date().toISOString() };
    const proposal = existing
        ? (await supabaseRequest(settings, `safari_proposals?id=eq.${existing.id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(body) }))?.[0]
        : (await supabaseRequest(settings, "safari_proposals", {
            method: "POST", headers: { Prefer: "return=representation" },
            body: JSON.stringify({
                enquiry_id: parent.enquiry_id, itinerary_id: parent.id, itinerary_version: version,
                status: "draft", ...body, created_by: staffEmail
            })
        }))?.[0];
    if (!proposal?.id) throw new Error("The PDF was uploaded but its proposal record could not be saved.");
    return proposal;
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "POST"].includes(req.method)) {
        res.setHeader("Allow", "GET, POST");
        return jsonResponse(res, 405, { error: "Method not allowed." });
    }
    let staff;
    try { staff = await requireStaff(req, res); }
    catch (error) {
        console.error("Proposal PDF authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;

    if (req.method === "GET") {
        const itineraryId = req.query?.itineraryId || "";
        const version = Number(req.query?.version);
        if (!UUID.test(itineraryId) || !Number.isInteger(version) || version < 1) return jsonResponse(res, 400, { error: "Select a valid itinerary version." });
        try {
            const query = new URLSearchParams({ select: "id,private_pdf_path", itinerary_id: `eq.${itineraryId}`, itinerary_version: `eq.${version}`, limit: "1" });
            const proposal = (await supabaseRequest(staff.settings, `safari_proposals?${query}`))?.[0];
            if (!proposal?.private_pdf_path) return jsonResponse(res, 404, { error: "No PDF has been uploaded for this itinerary version yet." });
            return jsonResponse(res, 200, { proposalId: proposal.id, downloadUrl: await signPath(staff.settings, proposal.private_pdf_path) });
        } catch (error) {
            console.error("Proposal PDF status could not be loaded.", { message: error.message });
            return jsonResponse(res, 503, { error: "Proposal PDF details could not be loaded." });
        }
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const totalPrice = body.totalPrice === null || body.totalPrice === "" || body.totalPrice === undefined ? null : Number(body.totalPrice);
    const currency = typeof body.currency === "string" ? body.currency.toUpperCase() : "";
    if (!UUID.test(body.itineraryId || "") || !Number.isInteger(body.version) || body.version < 1) return jsonResponse(res, 400, { error: "Select a valid itinerary version." });
    if (totalPrice !== null && (!Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 100000000)) return jsonResponse(res, 400, { error: "The proposal total is invalid." });
    if (totalPrice !== null && !["USD", "KES", "EUR", "GBP"].includes(currency)) return jsonResponse(res, 400, { error: "Choose a supported currency for the proposal total." });

    try {
        const parentQuery = new URLSearchParams({ select: "id,enquiry_id,status,current_version", id: `eq.${body.itineraryId}`, limit: "1" });
        const parent = (await supabaseRequest(staff.settings, `safari_itineraries?${parentQuery}`))?.[0];
        if (!parent || !["draft", "preparing", "approved"].includes(parent.status)) return jsonResponse(res, 404, { error: "This proposal draft could not be found." });
        if (Number(parent.current_version) !== body.version) return jsonResponse(res, 409, { error: "The PDF must match the latest itinerary version. Preview and save the current version first." });

        const action = body.action || "create_upload";
        if (action === "create_upload") {
            const storagePath = `${parent.enquiry_id}/${parent.id}-v${body.version}-${randomUUID()}.pdf`;
            const signed = await uploadUrl(staff.settings, storagePath);
            return jsonResponse(res, 200, { storagePath, uploadUrl: signed.uploadUrl, token: signed.token, message: "Upload link created. It is limited to this private PDF path." });
        }
        if (action !== "finalize" || typeof body.storagePath !== "string") return jsonResponse(res, 400, { error: "Choose a valid proposal upload action." });
        const expectedPrefix = `${parent.enquiry_id}/${parent.id}-v${body.version}-`;
        if (!body.storagePath.startsWith(expectedPrefix) || !body.storagePath.endsWith(".pdf") || body.storagePath.includes("..")) return jsonResponse(res, 400, { error: "The uploaded file path does not match this itinerary version." });
        const path = body.storagePath.split("/").map(encodeURIComponent).join("/");
        const verified = await fetch(`${staff.settings.supabaseUrl}/storage/v1/object/info/${BUCKET}/${path}`, { method: "HEAD", headers: storageHeaders(staff.settings) });
        if (!verified.ok || !String(verified.headers.get("content-type") || "").includes("application/pdf")) return jsonResponse(res, 400, { error: "The uploaded PDF could not be verified in private storage." });
        const proposal = await saveProposalRecord(staff.settings, staff.email, parent, body.version, body.storagePath, totalPrice, currency);
        const downloadUrl = await signPath(staff.settings, body.storagePath);
        return jsonResponse(res, 201, { proposalId: proposal.id, downloadUrl, expiresInSeconds: 604800, message: "Private PDF uploaded. Its download link expires in seven days." });
    } catch (error) {
        console.error("Proposal PDF operation failed.", { message: error.message });
        return jsonResponse(res, 503, { error: error.message || "The PDF could not be uploaded. Please try again." });
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "10kb" } } };

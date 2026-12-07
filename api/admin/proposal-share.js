const { jsonResponse, requireStaff, supabaseRequest, sendMail } = require("../../lib/booking-portal");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{12}$/i;
const BUCKET = "safari-proposals";

function storageHeaders(settings) {
    const headers = { apikey: settings.supabaseServiceRoleKey, "Content-Type": "application/json" };
    if (!settings.supabaseServiceRoleKey.startsWith("sb_")) headers.Authorization = `Bearer ${settings.supabaseServiceRoleKey}`;
    return headers;
}

async function createDownloadLink(settings, path) {
    const response = await fetch(`${settings.supabaseUrl}/storage/v1/object/sign/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`, {
        method: "POST", headers: storageHeaders(settings), body: JSON.stringify({ expiresIn: 7 * 24 * 60 * 60 })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.signedURL) throw new Error("A secure proposal download link could not be created.");
    return data.signedURL.startsWith("http") ? data.signedURL : `${settings.supabaseUrl}/storage/v1${data.signedURL}`;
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
        console.error("Proposal sharing authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;
    const proposalId = req.method === "GET" ? req.query?.proposalId : req.body?.proposalId;
    if (typeof proposalId !== "string" || !UUID.test(proposalId)) return jsonResponse(res, 400, { error: "Select a valid proposal." });

    try {
        const proposalQuery = new URLSearchParams({ select: "id,enquiry_id,itinerary_id,itinerary_version,status,private_pdf_path", id: `eq.${proposalId}`, limit: "1" });
        const proposal = (await supabaseRequest(staff.settings, `safari_proposals?${proposalQuery}`))?.[0];
        if (!proposal?.private_pdf_path) return jsonResponse(res, 404, { error: "Upload a proposal PDF before sharing it." });
        const enquiryQuery = new URLSearchParams({ select: "name,email,phone,destination,travel_start_date,travel_end_date", id: `eq.${proposal.enquiry_id}`, limit: "1" });
        const customer = (await supabaseRequest(staff.settings, `customer_enquiries?${enquiryQuery}`))?.[0];
        const versionQuery = new URLSearchParams({ select: "content", itinerary_id: `eq.${proposal.itinerary_id}`, version: `eq.${proposal.itinerary_version}`, limit: "1" });
        const content = (await supabaseRequest(staff.settings, `safari_itinerary_versions?${versionQuery}`))?.[0]?.content || {};
        const downloadUrl = await createDownloadLink(staff.settings, proposal.private_pdf_path);

        if (req.method === "GET") {
            const message = `Hello ${customer?.name || "there"}, your Eagle Pam safari proposal is ready to view: ${downloadUrl}\n\nThis link is available for 7 days. Please contact us with any questions. Eagle Pam Expeditions & Travel · WhatsApp +254 111 932279 · eaglepamexpeditionsandtravel.com`;
            const whatsappUrl = customer?.phone ? `https://wa.me/${customer.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}` : `https://wa.me/?text=${encodeURIComponent(message)}`;
            return jsonResponse(res, 200, { downloadUrl, whatsappUrl, customerEmail: customer?.email || "", message });
        }

        const action = req.body?.action;
        if (action === "email") {
            if (!["draft", "sent"].includes(proposal.status)) return jsonResponse(res, 409, { error: "Only a draft or previously sent proposal can be emailed." });
            if (req.body?.approved !== true) return jsonResponse(res, 400, { error: "Confirm that staff reviewed and approved this proposal before sending." });
            if (!customer?.email) return jsonResponse(res, 400, { error: "Add a valid customer email address before sending." });
            if (Array.isArray(content.staffReviewNotes) && content.staffReviewNotes.length) return jsonResponse(res, 409, { error: "Resolve the staff review notes before sending this proposal." });
            if (content.pricing?.totalPrice === null || !content.pricing?.currency) return jsonResponse(res, 409, { error: "Enter the final package total and currency before sending this proposal." });
            const sent = await sendMail({
                to: customer.email,
                subject: `Your Eagle Pam safari proposal${content.title ? `: ${content.title}` : ""}`,
                text: `Dear ${customer.name || "traveller"},\n\nYour safari proposal is ready: ${downloadUrl}\n\nThis private link expires in seven days. Please contact us if you would like to discuss any part of the proposal.\n\nEagle Pam Expeditions & Travel\nWhatsApp: +254 111 932279\nWebsite: https://eaglepamexpeditionsandtravel.com`
            });
            if (!sent) return jsonResponse(res, 503, { error: "Email could not be sent. Check RESEND_API_KEY and the sender domain configuration." });
        } else if (action === "record_response") {
            const responseStatus = req.body?.response;
            if (!["accepted", "declined"].includes(responseStatus)) return jsonResponse(res, 400, { error: "Record an accepted or declined customer response." });
            const responded = await supabaseRequest(staff.settings, `safari_proposals?id=eq.${proposal.id}`, {
                method: "PATCH", headers: { Prefer: "return=representation" },
                body: JSON.stringify({ status: responseStatus, customer_response_at: new Date().toISOString(), updated_by: staff.email, updated_at: new Date().toISOString() })
            });
            await supabaseRequest(staff.settings, `safari_itineraries?id=eq.${proposal.itinerary_id}`, {
                method: "PATCH",
                body: JSON.stringify({ status: responseStatus, updated_by: staff.email, updated_at: new Date().toISOString() })
            });
            return jsonResponse(res, 200, { proposal: responded?.[0] || null, message: `Customer response recorded as ${responseStatus}.` });
        } else if (action !== "record_whatsapp_sent") {
            return jsonResponse(res, 400, { error: "Choose email sending or confirm that the WhatsApp message was sent." });
        }

        const updated = await supabaseRequest(staff.settings, `safari_proposals?id=eq.${proposal.id}`, {
            method: "PATCH", headers: { Prefer: "return=representation" },
            body: JSON.stringify({ status: "sent", sent_at: new Date().toISOString(), sent_by: staff.email, updated_by: staff.email, updated_at: new Date().toISOString() })
        });
        return jsonResponse(res, 200, { proposal: updated?.[0] || null, message: action === "email" ? "Proposal email sent and recorded." : "WhatsApp proposal marked sent." });
    } catch (error) {
        console.error("Proposal share operation failed.", { message: error.message });
        return jsonResponse(res, 503, { error: error.message || "The proposal could not be shared." });
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "10kb" } } };

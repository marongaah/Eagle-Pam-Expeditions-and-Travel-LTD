const { jsonResponse, requireStaff, supabaseCount } = require("../../lib/booking-portal");

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return jsonResponse(res, 405, { error: "Method not allowed." });
    }

    let staff;
    try {
        staff = await requireStaff(req, res);
    } catch (error) {
        console.error("Staff dashboard authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const filters = (entries) => new URLSearchParams(entries).toString();
    try {
        const [newEnquiries, awaitingAttention, itinerariesPreparing, proposalsSent, confirmedBookings, declinedProposals] = await Promise.all([
            supabaseCount(staff.settings, "customer_enquiries", filters({ created_at: `gte.${sevenDaysAgo}` })),
            supabaseCount(staff.settings, "customer_enquiries", filters({ status: "in.(new,reviewing)" })),
            supabaseCount(staff.settings, "safari_itineraries", filters({ status: "in.(draft,preparing)" })),
            supabaseCount(staff.settings, "safari_proposals", filters({ status: "eq.sent" })),
            supabaseCount(staff.settings, "booking_requests", filters({ status: "eq.deposit_paid" })),
            supabaseCount(staff.settings, "safari_proposals", filters({ status: "eq.declined" }))
        ]);
        return jsonResponse(res, 200, {
            counts: { newEnquiries, awaitingAttention, itinerariesPreparing, proposalsSent, confirmedBookings, declinedProposals }
        });
    } catch (error) {
        console.error("Staff dashboard counts could not be loaded.", error);
        return jsonResponse(res, 503, { error: "Dashboard totals are unavailable. Apply the staff portal database migration and try again." });
    }
};

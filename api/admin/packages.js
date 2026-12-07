const { jsonResponse, requireStaff, supabaseRequest } = require("../../lib/booking-portal");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURRENCIES = new Set(["USD", "KES", "EUR", "GBP"]);
const FIELDS = "id,slug,name,destination,duration_days,currency,price_from,accommodation_options,activities,inclusions,exclusions,images,transport_details,source_path,source_checked_at,needs_staff_review,active";

function lineList(value, max = 80) {
    return typeof value === "string" ? [...new Set(value.split("\n").map((item) => item.trim().slice(0, 500)).filter(Boolean))].slice(0, max) : [];
}

module.exports = async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (!["GET", "PATCH"].includes(req.method)) {
        res.setHeader("Allow", "GET, PATCH");
        return jsonResponse(res, 405, { error: "Method not allowed." });
    }
    let staff;
    try { staff = await requireStaff(req, res); }
    catch (error) {
        console.error("Safari package authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;

    if (req.method === "GET") {
        try {
            const query = new URLSearchParams({ select: FIELDS, order: "name.asc", limit: "100" });
            const packages = await supabaseRequest(staff.settings, `safari_packages?${query}`);
            return jsonResponse(res, 200, { packages });
        } catch (error) {
            console.error("Safari packages could not be loaded.", error);
            return jsonResponse(res, 503, { error: "Safari packages could not be loaded. Apply the package and enquiry database migration first." });
        }
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (!UUID.test(body.id || "")) return jsonResponse(res, 400, { error: "Select a valid safari package." });
    const errors = [];
    const durationDays = body.durationDays === "" || body.durationDays === null ? null : Number(body.durationDays);
    const priceFrom = body.priceFrom === "" || body.priceFrom === null ? null : Number(body.priceFrom);
    const currency = typeof body.currency === "string" ? body.currency.toUpperCase() : "";
    const packageData = {
        destination: typeof body.destination === "string" ? body.destination.trim().slice(0, 500) : "",
        duration_days: durationDays,
        currency: CURRENCIES.has(currency) ? currency : null,
        price_from: priceFrom,
        accommodation_options: lineList(body.accommodationOptions),
        activities: lineList(body.activities),
        inclusions: lineList(body.inclusions),
        exclusions: lineList(body.exclusions),
        images: lineList(body.images, 20),
        transport_details: typeof body.transportDetails === "string" ? body.transportDetails.trim().slice(0, 2000) : "",
        active: body.active !== false,
        needs_staff_review: body.needsStaffReview !== false,
        source_checked_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
    };
    if (durationDays !== null && (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 60)) errors.push("Duration must be 1 to 60 days.");
    if (priceFrom !== null && (!Number.isFinite(priceFrom) || priceFrom < 0 || priceFrom > 100000000)) errors.push("Enter a valid published starting price.");
    if (priceFrom !== null && !packageData.currency) errors.push("Choose a supported currency for the package price.");
    if (!packageData.needs_staff_review && (!packageData.activities.length || !packageData.accommodation_options.length || !packageData.inclusions.length || !packageData.exclusions.length || !packageData.transport_details)) {
        errors.push("To enable this package for AI, fill in source-checked activities, accommodation, inclusions, exclusions and transport. Leave it in review if the website page does not provide those facts.");
    }
    if (errors.length) return jsonResponse(res, 400, { error: errors[0], errors });

    try {
        const updated = await supabaseRequest(staff.settings, `safari_packages?id=eq.${body.id}`, {
            method: "PATCH", headers: { Prefer: "return=representation" },
            body: JSON.stringify(packageData)
        });
        if (!updated?.length) return jsonResponse(res, 404, { error: "Safari package could not be found." });
        return jsonResponse(res, 200, { package: updated[0], message: packageData.needs_staff_review ? "Package saved in the review queue." : "Source-checked package enabled for AI itinerary drafts." });
    } catch (error) {
        console.error("Safari package could not be saved.", error);
        return jsonResponse(res, 503, { error: "Safari package could not be saved. Please try again." });
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "40kb" } } };

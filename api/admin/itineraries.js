const { jsonResponse, requireStaff, supabaseRequest } = require("../../lib/booking-portal");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CURRENCIES = new Set(["USD", "KES", "EUR", "GBP"]);

function cleanText(value, max = 4000) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanList(value, maxItems = 40, maxText = 500) {
    return Array.isArray(value) ? [...new Set(value.filter((item) => typeof item === "string").map((item) => cleanText(item, maxText)).filter(Boolean))].slice(0, maxItems) : [];
}

function normalizeContent(input) {
    const errors = [];
    if (!input || typeof input !== "object" || Array.isArray(input)) return { errors: ["Add a valid itinerary draft."], content: null };
    const days = Array.isArray(input.days) ? input.days.slice(0, 60).map((day, index) => ({
        day: index + 1,
        title: cleanText(day?.title, 180),
        destination: cleanText(day?.destination, 180),
        description: cleanText(day?.description, 4000),
        activities: cleanList(day?.activities, 20, 180),
        accommodation: cleanText(day?.accommodation, 500),
        transport: cleanText(day?.transport, 500),
        meals: cleanText(day?.meals, 300)
    })) : [];
    if (!days.length) errors.push("An itinerary needs at least one day.");
    if (Array.isArray(input.days) && input.days.length > 60) errors.push("An itinerary cannot contain more than 60 days.");
    const totalRaw = input.pricing?.totalPrice;
    const totalPrice = totalRaw === "" || totalRaw === null || totalRaw === undefined ? null : Number(totalRaw);
    const currency = cleanText(input.pricing?.currency, 3).toUpperCase();
    if (totalPrice !== null && (!Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 100000000)) errors.push("Enter a valid final total price.");
    if (totalPrice !== null && !CURRENCIES.has(currency)) errors.push("Choose USD, KES, EUR, or GBP for the final total.");
    const quoteLines = Array.isArray(input.pricing?.quoteLines) ? input.pricing.quoteLines.slice(0, 30).map((line) => {
        const amount = line?.amount === "" || line?.amount === null || line?.amount === undefined ? null : Number(line.amount);
        const lineCurrency = cleanText(line?.currency || currency, 3).toUpperCase();
        if (amount !== null && (!Number.isFinite(amount) || amount < 0 || amount > 100000000)) errors.push("Enter valid amounts for each pricing line.");
        if (amount !== null && !CURRENCIES.has(lineCurrency)) errors.push("Choose a supported currency for each pricing line.");
        return { label: cleanText(line?.label, 160), amount, currency: lineCurrency || null };
    }) : [];
    if (Array.isArray(input.pricing?.quoteLines) && input.pricing.quoteLines.length > 30) errors.push("A quote can contain up to 30 pricing lines.");
    if (quoteLines.some((line) => !line.label)) errors.push("Give each pricing line a label.");

    return {
        errors,
        content: {
            title: cleanText(input.title, 180),
            introduction: cleanText(input.introduction, 3000),
            overview: cleanText(input.overview, 4000),
            days,
            travel_information: cleanList(input.travel_information, 30),
            staffReviewNotes: cleanList(input.staffReviewNotes, 60),
            inclusions: cleanList(input.inclusions, 60),
            exclusions: cleanList(input.exclusions, 60),
            selectedPackageIds: cleanList(input.selectedPackageIds, 10, 80),
            packageFacts: Array.isArray(input.packageFacts) ? input.packageFacts.slice(0, 10).map((item) => ({
                id: cleanText(item?.id, 80), name: cleanText(item?.name, 180), destination: cleanText(item?.destination, 500),
                durationDays: Number.isInteger(item?.durationDays) ? item.durationDays : null, sourcePath: cleanText(item?.sourcePath, 300),
                images: cleanList(item?.images, 12, 500)
            })) : [],
            pricing: {
                packageReferences: Array.isArray(input.pricing?.packageReferences) ? input.pricing.packageReferences.slice(0, 10).map((item) => ({
                    packageId: cleanText(item?.packageId, 80), packageName: cleanText(item?.packageName, 180),
                    publishedPriceFrom: item?.publishedPriceFrom !== null && item?.publishedPriceFrom !== undefined && Number.isFinite(Number(item.publishedPriceFrom)) ? Number(item.publishedPriceFrom) : null,
                    currency: CURRENCIES.has(String(item?.currency || "").toUpperCase()) ? String(item.currency).toUpperCase() : null,
                    source: cleanText(item?.source, 300), requiresStaffConfirmation: true
                })) : [],
                quoteLines,
                totalPrice,
                currency: CURRENCIES.has(currency) ? currency : null,
                requiresStaffConfirmation: true
            },
            status: "draft"
        }
    };
}

async function getItinerary(settings, query) {
    const params = new URLSearchParams({ select: "id,enquiry_id,status,current_version,created_by,updated_by,updated_at", order: "updated_at.desc", limit: "1" });
    if (query.itineraryId) params.set("id", `eq.${query.itineraryId}`);
    else params.set("enquiry_id", `eq.${query.enquiryId}`);
    const itinerary = (await supabaseRequest(settings, `safari_itineraries?${params}`))?.[0];
    if (!itinerary) return null;
    const versionQuery = new URLSearchParams({ select: "version,content,created_at,created_by", itinerary_id: `eq.${itinerary.id}`, version: `eq.${itinerary.current_version}`, limit: "1" });
    const version = (await supabaseRequest(settings, `safari_itinerary_versions?${versionQuery}`))?.[0];
    if (!version) return null;
    const customerQuery = new URLSearchParams({ select: "name,email,phone,country,destination,travel_start_date,travel_end_date,adults,children", id: `eq.${itinerary.enquiry_id}`, limit: "1" });
    const customer = (await supabaseRequest(settings, `customer_enquiries?${customerQuery}`))?.[0] || null;
    return { ...itinerary, content: version.content, versionCreatedAt: version.created_at, customer };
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
        console.error("Itinerary authorization failed.", error);
        return jsonResponse(res, 503, { error: "Staff sign-in is temporarily unavailable." });
    }
    if (!staff) return;

    const body = req.body && typeof req.body === "object" ? req.body : {};
    try {
        if (req.method === "GET") {
            const itineraryId = typeof req.query?.itineraryId === "string" ? req.query.itineraryId : "";
            const enquiryId = typeof req.query?.enquiryId === "string" ? req.query.enquiryId : "";
            if ((!itineraryId && !enquiryId) || (itineraryId && !UUID.test(itineraryId)) || (enquiryId && !UUID.test(enquiryId))) {
                return jsonResponse(res, 400, { error: "Select an enquiry or itinerary." });
            }
            const itinerary = await getItinerary(staff.settings, { itineraryId, enquiryId });
            if (!itinerary) return jsonResponse(res, 404, { error: "There is no saved itinerary draft for this enquiry yet." });
            return jsonResponse(res, 200, { itinerary });
        }

        if (!UUID.test(body.itineraryId || "") || !Number.isInteger(body.currentVersion)) return jsonResponse(res, 400, { error: "Select a valid itinerary draft to save." });
        const normalized = normalizeContent(body.content);
        if (normalized.errors.length) return jsonResponse(res, 400, { error: normalized.errors[0], errors: normalized.errors });
        const parentQuery = new URLSearchParams({ select: "id,enquiry_id,status,current_version", id: `eq.${body.itineraryId}`, limit: "1" });
        const parent = (await supabaseRequest(staff.settings, `safari_itineraries?${parentQuery}`))?.[0];
        if (!parent) return jsonResponse(res, 404, { error: "This itinerary draft could not be found." });
        if (!["draft", "preparing"].includes(parent.status)) return jsonResponse(res, 409, { error: "Only draft or preparing itineraries can be edited." });
        if (Number(parent.current_version) !== body.currentVersion) return jsonResponse(res, 409, { error: "This itinerary changed since it was opened. Reload the latest version before saving." });
        const nextVersion = Number(parent.current_version) + 1;
        await supabaseRequest(staff.settings, "safari_itinerary_versions", {
            method: "POST",
            body: JSON.stringify({ itinerary_id: parent.id, version: nextVersion, content: normalized.content, created_by: staff.email })
        });
        await supabaseRequest(staff.settings, `safari_itineraries?id=eq.${parent.id}`, {
            method: "PATCH",
            body: JSON.stringify({ current_version: nextVersion, status: "preparing", updated_by: staff.email, updated_at: new Date().toISOString() })
        });
        const itinerary = await getItinerary(staff.settings, { itineraryId: parent.id });
        return jsonResponse(res, 200, { itinerary, message: `Draft version ${nextVersion} saved.` });
    } catch (error) {
        console.error("Itinerary could not be loaded or saved.", { message: error.message });
        return jsonResponse(res, 503, { error: "The itinerary could not be loaded or saved. Please try again." });
    }
};

module.exports.config = { api: { bodyParser: { sizeLimit: "50kb" } } };

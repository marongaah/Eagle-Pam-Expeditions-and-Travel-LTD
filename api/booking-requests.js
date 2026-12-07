const { Resend } = require("resend");

const STAFF_INBOX = "info@eaglepamexpeditionsandtravel.com";
const CURRENCIES = new Set(["USD", "KES", "EUR", "GBP"]);

function text(value, maxLength) {
    return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function jsonResponse(res, status, payload) {
    return res.status(status).json(payload);
}

function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function parseAmount(value) {
    if (value === undefined || value === null || value === "") return null;
    if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 && amount <= 100000000
        ? Math.round(amount * 100) / 100
        : null;
}

function validDate(value) {
    if (!value) return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function bookingEmail(data) {
    return [
        "NEW SAFARI BOOKING REQUEST",
        "",
        `Safari: ${data.safari}`,
        `Requested departure: ${data.departureDate || "To be confirmed"}`,
        `Package option: ${data.packageOption || "Not specified"}`,
        `Guide language: ${data.guideLanguage || "Not specified"}`,
        `Travellers: ${data.travellerCount}`,
        `Estimated total: ${data.estimatedTotal === null ? "To be confirmed" : `${data.requestedCurrency} ${data.estimatedTotal}`}`,
        "",
        `Lead traveller: ${data.travellerName}`,
        `Email: ${data.email}`,
        `Phone / WhatsApp: ${data.phone}`,
        `City / country: ${data.country || "Not provided"}`,
        "",
        "Additional requests:",
        data.notes || "None provided.",
        "",
        "No payment has been collected. Availability and the final amount must be confirmed by the safari team."
    ].join("\n");
}

module.exports = async function handler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return jsonResponse(res, 405, { error: "Method not allowed." });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (text(body.website, 200)) {
        return jsonResponse(res, 200, { message: "Thank you, we'll reply shortly." });
    }

    const data = {
        travellerName: text(body.name, 120),
        email: text(body.email, 254),
        phone: text(body.phone, 50),
        country: text(body.country, 100),
        safari: text(body.safari, 180),
        departureDate: text(body.departureDate, 10),
        packageOption: text(body.packageOption, 120),
        guideLanguage: text(body.guideLanguage, 80),
        travellerCount: Number(body.travellerCount),
        requestedCurrency: text(body.currency, 3).toUpperCase(),
        estimatedTotal: parseAmount(body.estimatedTotal),
        notes: text(body.notes, 2000)
    };

    if (
        !data.travellerName ||
        !validEmail(data.email) ||
        !data.phone ||
        !data.safari ||
        !Number.isInteger(data.travellerCount) ||
        data.travellerCount < 1 ||
        data.travellerCount > 100 ||
        !CURRENCIES.has(data.requestedCurrency) ||
        (body.estimatedTotal !== null && body.estimatedTotal !== undefined && body.estimatedTotal !== "" && data.estimatedTotal === null) ||
        !validDate(data.departureDate)
    ) {
        return jsonResponse(res, 400, { error: "Please review your traveller and safari details and try again." });
    }

    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
        console.error("Booking request email is not configured: RESEND_API_KEY is missing.");
        return jsonResponse(res, 503, { error: "We couldn't send your request just now. Please try again later." });
    }

    const sender = process.env.ENQUIRY_FROM || "Eagle Pam Expeditions <enquiries@eaglepamexpeditionsandtravel.com>";
    const recipient = process.env.ENQUIRY_TO || STAFF_INBOX;
    const emailText = bookingEmail(data);

    try {
        const { error } = await new Resend(apiKey).emails.send({
            from: sender,
            to: [recipient],
            replyTo: data.email,
            subject: `New safari booking request | ${data.safari.replace(/[\r\n]+/g, " ")}`,
            text: emailText
        });
        if (error) throw error;
    } catch (error) {
        console.error("Booking request email could not be sent.", {
            name: error && error.name,
            message: error && error.message
        });
        return jsonResponse(res, 502, { error: "We couldn't send your request just now. Please try again later." });
    }

    return jsonResponse(res, 201, {
        mode: "email_only",
        message: "Request sent to the safari team. They will confirm availability and the final price before requesting any deposit."
    });
};

module.exports.config = { api: { bodyParser: { sizeLimit: "20kb" } } };
